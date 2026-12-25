const WebSocket = require('ws')
const cookieParser = require('cookie-parser')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Match = require('../models/Match')
const User = require('../models/User')
const { COOKIE_NAME } = require('../utils/generateToken')
const {
  subscribeMatch,
  subscribeLeaderboard,
  publishMatchEvent,
  publishLeaderboardEvent,
} = require('../services/redisPubSubService')

const clientsByMatch = new Map()
const leaderboardClients = new Set()
const publishedChatEvents = new Map()
const MAX_PUBLISHED_CHAT_EVENTS = 10_000

function createConnectionError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function getCookieValue(cookieHeader, name) {
  if (typeof cookieHeader !== 'string') return null
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(separator + 1).trim())
    } catch (_error) {
      return null
    }
  }
  return null
}

function getSocketToken(cookieHeader, authorizationHeader) {
  const signedCookie = getCookieValue(cookieHeader, COOKIE_NAME)
  if (signedCookie && process.env.COOKIE_SECRET) {
    const token = cookieParser.signedCookie(signedCookie, process.env.COOKIE_SECRET)
    if (typeof token === 'string') return token
  }
  return typeof authorizationHeader === 'string' &&
    authorizationHeader.startsWith('Bearer ')
    ? authorizationHeader.slice(7)
    : null
}

async function authenticateSocket(cookieHeader, authorizationHeader) {
  const token = getSocketToken(cookieHeader, authorizationHeader)
  if (!token || !process.env.JWT_SECRET) return null

  let payload
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET)
  } catch (_error) {
    return null
  }
  if (
    typeof payload !== 'object' ||
    typeof payload.sub !== 'string' ||
    !mongoose.Types.ObjectId.isValid(payload.sub)
  ) {
    return null
  }

  const user = await User.findById(payload.sub)
    .select('_id role isEmailVerified')
    .lean()
  return user && user.isEmailVerified
    ? { userId: String(user._id), role: user.role }
    : null
}

async function validateMatchConnection(requestUrl, headers = {}) {
  let url
  try {
    url = new URL(requestUrl, 'http://localhost')
  } catch (_error) {
    throw createConnectionError(400, 'Invalid WebSocket URL.')
  }

  if (url.pathname !== '/ws') {
    throw createConnectionError(404, 'WebSocket endpoint not found.')
  }

  if (headers.origin) {
    const normalizedOrigin = headers.origin.trim().replace(/\/+$/, '')
    const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
    if (!allowedOrigins.includes(normalizedOrigin)) {
      throw createConnectionError(403, 'Origin is not allowed.')
    }
  }

  const sinceValues = url.searchParams.getAll('since')
  if (sinceValues.length > 1) {
    throw createConnectionError(400, 'since must be a non-negative integer.')
  }

  let since = 0
  if (sinceValues.length === 1) {
    if (!/^\d+$/.test(sinceValues[0])) {
      throw createConnectionError(400, 'since must be a non-negative integer.')
    }

    since = Number(sinceValues[0])
    if (!Number.isSafeInteger(since)) {
      throw createConnectionError(400, 'since must be a non-negative integer.')
    }
  }

  const channelValues = url.searchParams.getAll('channels')
  if (channelValues.length > 1) {
    throw createConnectionError(400, 'channels must be a comma-separated list.')
  }
  const channels = channelValues.length === 0
    ? ['match']
    : channelValues[0].split(',')
  const isLeaderboardChannel =
    channels.length === 1 && channels[0] === 'leaderboard'
  if (
    channels.length === 0 ||
    channels.some((channel) => !['match', 'chat', 'leaderboard'].includes(channel)) ||
    (channels.includes('leaderboard') && !isLeaderboardChannel) ||
    new Set(channels).size !== channels.length
  ) {
    throw createConnectionError(400, 'channels must contain match, chat, or leaderboard.')
  }

  const matchIds = url.searchParams.getAll('matchId')
  if (isLeaderboardChannel) {
    if (matchIds.length !== 0) {
      throw createConnectionError(400, 'The leaderboard channel does not accept a matchId.')
    }

    const user = await authenticateSocket(headers.cookie, headers.authorization)
    if (!user) {
      throw createConnectionError(401, 'Authentication is required for leaderboard updates.')
    }
    return {
      matchId: null,
      since,
      channels,
      userId: user.userId,
      userRole: user.role,
    }
  }

  if (
    matchIds.length !== 1 ||
    !matchIds[0] ||
    matchIds[0].trim() !== matchIds[0]
  ) {
    throw createConnectionError(400, 'A valid matchId is required.')
  }

  const matchExists = await Match.exists({ matchId: matchIds[0] })
  if (!matchExists) {
    throw createConnectionError(404, 'Match not found.')
  }

  const userId = await authenticateSocket(headers.cookie, headers.authorization)
  return {
    matchId: matchIds[0],
    since,
    channels,
    userId: userId?.userId || null,
    userRole: userId?.role || null,
  }
}

const REPLAY_BATCH_SIZE = 100
const REPLAY_BATCH_DELAY_MS = 5
const REPLAY_BUFFER_LIMIT_BYTES = 1024 * 1024
const REPLAY_BUFFER_MAX_WAIT_MS = 1000

function removeClient(clientState) {
  if (!clientState.active) return

  clientState.active = false
  clientState.pending.clear()
  clientState.pendingCommentary.clear()
  clientState.pendingChat.clear()

  if (clientState.matchId === null) {
    leaderboardClients.delete(clientState)
  } else {
    const clients = clientsByMatch.get(clientState.matchId)
    if (!clients) return

    clients.delete(clientState)
    if (clients.size === 0) {
      clientsByMatch.delete(clientState.matchId)
    }
  }
}

function sendJson(clientState, json) {
  if (!clientState.active) return false
  if (clientState.socket.readyState !== WebSocket.OPEN) {
    removeClient(clientState)
    return false
  }

  try {
    clientState.socket.send(json, (error) => {
      if (error) {
        removeClient(clientState)
        clientState.socket.terminate()
      }
    })
    return true
  } catch (_error) {
    removeClient(clientState)
    clientState.socket.terminate()
    return false
  }
}

function sendEvent(clientState, event) {
  if (event.seq <= clientState.lastSentSeq) return false
  if (!sendJson(clientState, event.json)) return false

  clientState.lastSentSeq = event.seq
  return true
}

function sendCommentaryEvent(clientState, event) {
  return sendJson(clientState, event.json)
}

function createChatEvent(message, type) {
  const source = typeof message.toObject === 'function' ? message.toObject() : message
  return {
    id: String(source._id),
    createdAt: source.createdAt ? new Date(source.createdAt).getTime() : 0,
    json: JSON.stringify({ type, message: source }),
  }
}

function createScoreSnapshot(match) {
  if (!match) return null
  const source = typeof match.toObject === 'function' ? match.toObject() : match
  const fields = [
    'matchId',
    'cycleNumber',
    'cycleStartSeq',
    'status',
    'currentInnings',
    'currentScore',
    'legalBalls',
    'wickets',
    'overs',
    'currentRunRate',
    'currentTarget',
    'oversPerInnings',
    'battingTeamIndex',
    'bowlingTeamIndex',
    'currentBatsman',
    'nonStriker',
    'currentBowler',
    'lastBallSeq',
    'inningsScores',
  ]
  return Object.fromEntries(fields
    .filter((field) => source[field] !== undefined)
    .map((field) => [field, source[field]]))
}

function createBallEvent(ball, match, publishedAtMs = null) {
  const event = {
    type: 'ball',
    seq: ball.seq,
    ball,
    ...(Number.isSafeInteger(publishedAtMs) ? { publishedAtMs } : {}),
  }
  const score = createScoreSnapshot(match)
  if (score) event.score = score

  return {
    seq: ball.seq,
    json: JSON.stringify(event),
  }
}

function createCommentaryEvent(commentary) {
  return {
    seq: commentary.seq,
    json: JSON.stringify({
      type: 'commentary',
      seq: commentary.seq,
      commentary,
    }),
  }
}

async function replayBalls(clientState, since) {
  const replayFilter = { matchId: clientState.matchId, seq: { $gt: since } }
  const [balls, commentary] = clientState.channels.has('match')
    ? await Promise.all([
        Ball.find(replayFilter)
          .sort({ seq: 1 })
          .lean(),
        Commentary.find({
          matchId: clientState.matchId,
          seq: { $gte: since },
        })
          .sort({ seq: 1 })
          .lean(),
      ])
    : [[], []]

  if (!clientState.active) return

  const eventsBySeq = new Map()
  for (const ball of balls) {
    if (Number.isSafeInteger(ball.seq) && ball.seq > since) {
      eventsBySeq.set(ball.seq, createBallEvent(ball, null))
    }
  }
  for (const [seq, event] of clientState.pending) {
    if (!eventsBySeq.has(seq)) {
      eventsBySeq.set(seq, event)
    }
  }

  const events = Array.from(eventsBySeq.values()).sort((left, right) => left.seq - right.seq)
  const commentaryBySeq = new Map()
  for (const entry of commentary) {
    if (Number.isSafeInteger(entry.seq) && entry.seq >= since) {
      commentaryBySeq.set(entry.seq, createCommentaryEvent(entry))
    }
  }
  for (const [seq, event] of clientState.pendingCommentary) {
    commentaryBySeq.set(seq, event)
  }

  async function sendReplayBatch(replayEvents, sender) {
    for (let index = 0; index < replayEvents.length; index += REPLAY_BATCH_SIZE) {
      if (!clientState.active) return
      let waitedMs = 0
      while (
        clientState.socket.readyState === WebSocket.OPEN &&
        clientState.socket.bufferedAmount > REPLAY_BUFFER_LIMIT_BYTES
      ) {
        if (waitedMs >= REPLAY_BUFFER_MAX_WAIT_MS) {
          clientState.socket.close(1013, 'Replay buffer backpressure limit exceeded')
          removeClient(clientState)
          return
        }
        await new Promise((resolve) => setTimeout(resolve, REPLAY_BATCH_DELAY_MS))
        waitedMs += REPLAY_BATCH_DELAY_MS
      }
      const batch = replayEvents.slice(index, index + REPLAY_BATCH_SIZE)
      for (const event of batch) {
        if (!clientState.active) return
        sender(clientState, event)
      }
      if (index + REPLAY_BATCH_SIZE < replayEvents.length) {
        await new Promise((resolve) => setTimeout(resolve, REPLAY_BATCH_DELAY_MS))
      }
    }
  }

  await sendReplayBatch(events, sendEvent)
  const commentaryEvents = Array.from(commentaryBySeq.values())
    .sort((left, right) => left.seq - right.seq)
  await sendReplayBatch(commentaryEvents, sendCommentaryEvent)

  const chatEvents = Array.from(clientState.pendingChat.values())
    .sort((left, right) => left.createdAt - right.createdAt)
  await sendReplayBatch(chatEvents, (state, event) => sendJson(state, event.json))

  const finalPendingBalls = [...clientState.pending.values()]
    .filter((event) => event.seq > since)
    .sort((left, right) => left.seq - right.seq)
  for (const event of finalPendingBalls) {
    if (!clientState.active) return
    sendEvent(clientState, event)
  }

  clientState.pending.clear()
  clientState.pendingCommentary.clear()
  clientState.pendingChat.clear()
  clientState.replaying = false
}

async function handleMatchConnection(socket, {
  matchId,
  since,
  cycleNumber = 1,
  channels = ['match'],
  userId = null,
  userRole = null,
}) {
  const clientState = {
    socket,
    matchId,
    cycleNumber,
    userId,
    userRole,
    channels: new Set(channels),
    lastSentSeq: since,
    pending: new Map(),
    pendingCommentary: new Map(),
    pendingChat: new Map(),
    replaying: true,
    active: true,
  }

  if (matchId === null) {
    leaderboardClients.add(clientState)
    await subscribeLeaderboard((event) => {
      if (
        !event ||
        typeof event.type !== 'string' ||
        event.type !== 'leaderboard.updated'
      ) return
      for (const remoteClient of leaderboardClients) {
        if (remoteClient.active) sendJson(remoteClient, JSON.stringify(event))
      }
    })
  } else {
    let clients = clientsByMatch.get(matchId)
    if (!clients) {
      clients = new Set()
      clientsByMatch.set(matchId, clients)
    }
    clients.add(clientState)

    await subscribeMatch(matchId, (event) => {
      const remoteClients = clientsByMatch.get(matchId)
      if (!remoteClients) return
      if (event?.type === 'ball' && Number.isSafeInteger(event.seq)) {
        const remoteEvent = { seq: event.seq, json: JSON.stringify(event) }
        for (const remoteClient of remoteClients) {
          if (!remoteClient.active || !remoteClient.channels.has('match')) continue
          if (remoteClient.replaying) remoteClient.pending.set(event.seq, remoteEvent)
          else sendEvent(remoteClient, remoteEvent)
        }
        return
      }
      if (event?.type === 'match.update') {
        for (const remoteClient of remoteClients) {
          if (remoteClient.active && remoteClient.channels.has('match')) {
            sendJson(remoteClient, JSON.stringify(event))
          }
        }
        return
      }
      if (event?.type === 'commentary') {
        for (const remoteClient of remoteClients) {
          if (remoteClient.active && remoteClient.channels.has('match')) {
            sendJson(remoteClient, JSON.stringify(event))
          }
        }
        return
      }
      if (event?.type === 'chat.message' || event?.type === 'chat.moderation') {
        for (const remoteClient of remoteClients) {
          if (remoteClient.active && remoteClient.channels.has('chat')) {
            sendJson(remoteClient, JSON.stringify(event))
          }
        }
      }
    })
  }

  socket.on('close', () => removeClient(clientState))
  socket.on('error', () => removeClient(clientState))

  replayBalls(clientState, since).catch((error) => {
    if (!clientState.active) return

    console.error(`[WebSocket] ball replay failed: ${error.name || 'Error'}`)
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({
        type: 'error',
        message: 'Unable to replay match balls.',
      }))
      socket.close(1011, 'Ball replay failed')
    }
    removeClient(clientState)
  })
}

function publishBall(ball, match) {
  if (
    !ball ||
    typeof ball.matchId !== 'string' ||
    !ball.matchId ||
    ball.matchId.trim() !== ball.matchId ||
    !Number.isSafeInteger(ball.seq) ||
    ball.seq < 1
  ) {
    throw new TypeError('Published ball must include a matchId and positive integer seq.')
  }

  const clients = clientsByMatch.get(ball.matchId)
  const event = createBallEvent(ball, match, Date.now())
  let recipientCount = 0

  if (clients) {
    for (const clientState of clients) {
      if (!clientState.channels.has('match')) continue
      if (!clientState.active || event.seq <= clientState.lastSentSeq) continue

      if (clientState.replaying) {
        clientState.pending.set(event.seq, event)
        recipientCount += 1
      } else if (sendEvent(clientState, event)) {
        recipientCount += 1
      }
    }
  }
  const redisPayload = JSON.parse(event.json)
  void publishMatchEvent(ball.matchId, redisPayload).catch((error) => {
    console.error(`[Redis] ball publish failed: ${error.name || 'Error'}`)
  })

  return recipientCount
}

function publishMatchUpdate(match) {
  if (!match || typeof match.matchId !== 'string' || !match.matchId) {
    throw new TypeError('Published match update requires a valid matchId.')
  }

  const clients = clientsByMatch.get(match.matchId)
  const score = createScoreSnapshot(match)
  const json = JSON.stringify({
    type: 'match.update',
    matchId: match.matchId,
    seq: match.lastBallSeq || 0,
    score,
  })
  let recipientCount = 0
  if (clients) {
    for (const clientState of clients) {
      if (clientState.active && clientState.channels.has('match') && sendJson(clientState, json)) {
        recipientCount += 1
      }
    }
  }
  void publishMatchEvent(match.matchId, JSON.parse(json)).catch((error) => {
    console.error(`[Redis] match-update publish failed: ${error.name || 'Error'}`)
  })
  return recipientCount
}

function publishCommentary(commentary) {
  if (
    !commentary ||
    typeof commentary.matchId !== 'string' ||
    !commentary.matchId ||
    commentary.matchId.trim() !== commentary.matchId ||
    !Number.isSafeInteger(commentary.seq) ||
    commentary.seq < 1
  ) {
    throw new TypeError('Published commentary must include a matchId and positive integer seq.')
  }

  const clients = clientsByMatch.get(commentary.matchId)
  const event = createCommentaryEvent(commentary)
  let recipientCount = 0

  if (clients) {
    for (const clientState of clients) {
      if (!clientState.channels.has('match')) continue
      if (!clientState.active) continue
      if (clientState.replaying) {
        clientState.pendingCommentary.set(event.seq, event)
        recipientCount += 1
      } else if (sendCommentaryEvent(clientState, event)) {
        recipientCount += 1
      }
    }
  }

  const redisPayload = JSON.parse(event.json)
  void publishMatchEvent(commentary.matchId, redisPayload)

  return recipientCount
}

function publishChatMessage(message, type = 'chat.message') {
  if (
    !message ||
    typeof message.matchId !== 'string' ||
    !message.matchId ||
    message.matchId.trim() !== message.matchId ||
    !message._id ||
    !['chat.message', 'chat.moderation'].includes(type)
  ) {
    throw new TypeError('Published chat message must include a matchId and message id.')
  }

  const event = createChatEvent(message, type)
  const eventKey = `${event.id}:${type}:${event.createdAt}`
  if (publishedChatEvents.has(eventKey)) return 0
  publishedChatEvents.set(eventKey, true)
  if (publishedChatEvents.size > MAX_PUBLISHED_CHAT_EVENTS) {
    publishedChatEvents.delete(publishedChatEvents.keys().next().value)
  }

  const clients = clientsByMatch.get(message.matchId)

  let recipientCount = 0
  if (clients) {
    for (const clientState of clients) {
      if (!clientState.active || !clientState.userId || !clientState.channels.has('chat')) continue
      if (
        message.moderationStatus === 'flagged' &&
        clientState.userId !== String(message.userId) &&
        clientState.userRole !== 'admin'
      ) continue
      if (clientState.replaying) {
        clientState.pendingChat.set(event.id, event)
        recipientCount += 1
      } else if (sendJson(clientState, event.json)) {
        recipientCount += 1
      }
    }
  }
  void publishMatchEvent(message.matchId, JSON.parse(event.json))
  return recipientCount
}

function publishLeaderboardUpdate(identity) {
  if (
    !identity ||
    typeof identity.matchId !== 'string' ||
    !identity.matchId ||
    identity.matchId.trim() !== identity.matchId ||
    !Number.isSafeInteger(identity.cycleNumber) ||
    !Number.isSafeInteger(identity.innings) ||
    !Number.isSafeInteger(identity.overNumber)
  ) {
    throw new TypeError('Leaderboard updates require a valid scored-over identity.')
  }

  const json = JSON.stringify({
    type: 'leaderboard.updated',
    matchId: identity.matchId,
    cycleNumber: identity.cycleNumber,
    innings: identity.innings,
    overNumber: identity.overNumber,
  })
  let recipientCount = 0
  for (const clientState of leaderboardClients) {
    if (clientState.active && sendJson(clientState, json)) {
      recipientCount += 1
    }
  }
  void publishLeaderboardEvent(JSON.parse(json)).catch((error) => {
    console.error(`[Redis] leaderboard publish failed: ${error.name || 'Error'}`)
  })
  return recipientCount
}

module.exports = {
  handleMatchConnection,
  publishBall,
  publishMatchUpdate,
  publishChatMessage,
  publishCommentary,
  publishLeaderboardUpdate,
  validateMatchConnection,
}
