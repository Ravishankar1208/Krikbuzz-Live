const { randomUUID } = require('node:crypto')

const instanceId = randomUUID()
const handlersByMatch = new Map()
const seenEvents = new Map()
const MAX_SEEN_EVENTS = 10_000
const distributedCounters = new Map()

let publisher = null
let subscriber = null
let Redis = null
let closing = false

try {
  Redis = require('ioredis')
} catch (_error) {
  Redis = null
}

function getRedisUrl() {
  return typeof process.env.REDIS_URL === 'string' && process.env.REDIS_URL.trim()
    ? process.env.REDIS_URL.trim()
    : null
}

function rememberEvent(matchId, eventId) {
  let seen = seenEvents.get(matchId)
  if (!seen) {
    seen = new Set()
    seenEvents.set(matchId, seen)
  }
  seen.add(eventId)
  if (seen.size > MAX_SEEN_EVENTS) {
    seen.delete(seen.values().next().value)
  }
}

function hasSeenEvent(matchId, eventId) {
  return Boolean(seenEvents.get(matchId)?.has(eventId))
}

function eventIdentity(event) {
  if (typeof event.eventId === 'string') return event.eventId
  if (Number.isSafeInteger(event.seq)) return `${event.type || 'event'}:${event.seq}`
  if (typeof event._id === 'string') return `${event.type || 'event'}:${event._id}`
  return `${event.type || 'event'}:${randomUUID()}`
}

function createRedisClient(redisUrl) {
  const client = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 750,
    retryStrategy(times) {
      if (closing || times > 20) return null
      return Math.min(100 * times, 1000)
    },
  })
  client.on('error', (error) => {
    if (!closing) console.error(`[Redis] client unavailable: ${error.name || 'Error'}`)
  })
  return client
}

async function restoreSubscriptions() {
  if (!subscriber || subscriber.status !== 'ready' || closing) return
  const channels = [...handlersByMatch.keys()].map((matchId) =>
    matchId === '*leaderboard*'
      ? 'krikbuzz:leaderboard:events'
      : `krikbuzz:match:${matchId}:events`
  )
  if (channels.length > 0) await subscriber.subscribe(...channels)
}

async function ensureRedis() {
  const redisUrl = getRedisUrl()
  if (closing || !redisUrl || !Redis) return false

  if (
    publisher &&
    subscriber &&
    publisher.status === 'ready' &&
    subscriber.status === 'ready'
  ) {
    return true
  }

  if (!publisher || ['end', 'close'].includes(publisher.status)) {
    publisher = createRedisClient(redisUrl)
  }
  if (!subscriber || ['end', 'close'].includes(subscriber.status)) {
    subscriber = createRedisClient(redisUrl)
    subscriber.on('message', (channel, raw) => {
      try {
        if (channel === 'krikbuzz:leaderboard:events') {
          const event = JSON.parse(raw)
          if (event?.originInstanceId === instanceId) return
          const eventId = eventIdentity(event)
          if (hasSeenEvent('*leaderboard*', eventId)) return
          rememberEvent('*leaderboard*', eventId)
          for (const handler of handlersByMatch.get('*leaderboard*') || []) handler(event)
          return
        }
        const prefix = 'krikbuzz:match:'
        if (!channel.startsWith(prefix) || !channel.endsWith(':events')) return
        const matchId = channel.slice(prefix.length, -':events'.length)
        const event = JSON.parse(raw)
        if (
          event?.originInstanceId === instanceId ||
          typeof event?.matchId !== 'string'
        ) return
        const eventId = eventIdentity(event)
        if (hasSeenEvent(matchId, eventId)) return
        rememberEvent(matchId, eventId)
        for (const handler of handlersByMatch.get(matchId) || []) handler(event)
      } catch (error) {
        console.error(`[Redis] invalid event: ${error.name || 'Error'}`)
      }
    })
    subscriber.on('ready', () => {
      void restoreSubscriptions().catch((error) => {
        console.error(`[Redis] subscription restore failed: ${error.name || 'Error'}`)
      })
    })
  }

  await Promise.all([
    publisher.status === 'wait'
      ? publisher.connect().catch(() => {})
      : Promise.resolve(),
    subscriber.status === 'wait'
      ? subscriber.connect().catch(() => {})
      : Promise.resolve(),
  ])

  return publisher.status === 'ready' && subscriber.status === 'ready'
}

async function subscribeMatch(matchId, handler) {
  if (!matchId || typeof handler !== 'function') return false
  if (!handlersByMatch.has(matchId)) handlersByMatch.set(matchId, new Set())
  handlersByMatch.get(matchId).add(handler)
  if (!await ensureRedis()) return false
  try {
    await subscriber.subscribe(`krikbuzz:match:${matchId}:events`)
    return true
  } catch (error) {
    console.error(`[Redis] subscribe failed: ${error.name || 'Error'}`)
    return false
  }
}

async function subscribeLeaderboard(handler) {
    if (typeof handler !== 'function') return false
    if (!handlersByMatch.has('*leaderboard*')) handlersByMatch.set('*leaderboard*', new Set())
    handlersByMatch.get('*leaderboard*').add(handler)
    if (!await ensureRedis()) return false
    try {
      await subscriber.subscribe('krikbuzz:leaderboard:events')
      return true
    } catch (error) {
      console.error(`[Redis] leaderboard subscribe failed: ${error.name || 'Error'}`)
      return false
    }
}

async function publishLeaderboardEvent(event) {
    if (!event) return false
    if (!await ensureRedis()) return false
    try {
      await publisher.publish(
        'krikbuzz:leaderboard:events',
        JSON.stringify({
          ...event,
          originInstanceId: instanceId,
          eventId: eventIdentity(event),
        })
      )
      return true
    } catch (error) {
      console.error(`[Redis] leaderboard publish failed: ${error.name || 'Error'}`)
      return false
    }
}

async function publishMatchEvent(matchId, event) {
  if (!matchId || !event) return false
  if (!await ensureRedis()) return false
  const eventId = eventIdentity(event)
  const payload = {
    ...event,
    originInstanceId: instanceId,
    eventId,
  }
  try {
    await publisher.publish(
      `krikbuzz:match:${matchId}:events`,
      JSON.stringify(payload)
    )
    return true
  } catch (error) {
    console.error(`[Redis] publish failed: ${error.name || 'Error'}`)
    return false
  }
}

async function checkDistributedLimit({ key, limit, windowMs }) {
  if (typeof limit !== 'number' || limit < 1 || typeof windowMs !== 'number' || windowMs < 1) {
    throw new TypeError('Invalid distributed rate-limit configuration.')
  }
  if (await ensureRedis()) {
    const redisKey = `krikbuzz:rate:${key}`
    const script = [
      'local count = redis.call("INCR", KEYS[1])',
      'if count == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end',
      'if count > tonumber(ARGV[2]) then return 0 end',
      'return 1',
    ].join('\n')
    try {
      const allowed = await publisher.eval(script, 1, redisKey, String(windowMs), String(limit))
      return Boolean(Number(allowed))
    } catch (error) {
      console.error(`[Redis] rate limit unavailable: ${error.name || 'Error'}`)
    }
  }

  const now = Date.now()
  let counter = distributedCounters.get(key)
  if (!counter || now >= counter.resetAt) {
    counter = { count: 0, resetAt: now + windowMs }
    distributedCounters.set(key, counter)
  }
  counter.count += 1
  return counter.count <= limit
}

async function closeRedis() {
  closing = true
  const clients = [publisher, subscriber].filter(Boolean)
  publisher = null
  subscriber = null
  for (const client of clients) {
    client.removeAllListeners()
    await client.quit().catch(() => client.disconnect())
  }
  handlersByMatch.clear()
  seenEvents.clear()
  distributedCounters.clear()
}

module.exports = {
  instanceId,
  subscribeMatch,
  subscribeLeaderboard,
  publishMatchEvent,
  publishLeaderboardEvent,
  checkDistributedLimit,
  closeRedis,
}
