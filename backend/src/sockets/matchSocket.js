const WebSocket = require('ws')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Match = require('../models/Match')

const clientsByMatch = new Map()

function createConnectionError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

async function validateMatchConnection(requestUrl) {
  let url
  try {
    url = new URL(requestUrl, 'http://localhost')
  } catch (_error) {
    throw createConnectionError(400, 'Invalid WebSocket URL.')
  }

  if (url.pathname !== '/ws') {
    throw createConnectionError(404, 'WebSocket endpoint not found.')
  }

  const matchIds = url.searchParams.getAll('matchId')
  if (
    matchIds.length !== 1 ||
    !matchIds[0] ||
    matchIds[0].trim() !== matchIds[0]
  ) {
    throw createConnectionError(400, 'A valid matchId is required.')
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

  const matchExists = await Match.exists({ matchId: matchIds[0] })
  if (!matchExists) {
    throw createConnectionError(404, 'Match not found.')
  }

  return { matchId: matchIds[0], since }
}

function removeClient(clientState) {
  if (!clientState.active) return

  clientState.active = false
  clientState.pending.clear()

  const clients = clientsByMatch.get(clientState.matchId)
  if (!clients) return

  clients.delete(clientState)
  if (clients.size === 0) {
    clientsByMatch.delete(clientState.matchId)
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

function createScoreSnapshot(match) {
  if (!match) return null
  const source = typeof match.toObject === 'function' ? match.toObject() : match
  const fields = [
    'matchId',
    'status',
    'currentInnings',
    'currentScore',
    'legalBalls',
    'wickets',
    'overs',
    'currentRunRate',
    'currentTarget',
    'oversPerInnings',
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

function createBallEvent(ball, match) {
  const event = {
    type: 'ball',
    seq: ball.seq,
    ball,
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
  const [balls, commentary] = await Promise.all([
    Ball.find({
      matchId: clientState.matchId,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .lean(),
    Commentary.find({
      matchId: clientState.matchId,
      seq: { $gte: since },
    })
      .sort({ seq: 1 })
      .lean(),
  ])

  if (!clientState.active) return

  const eventsBySeq = new Map()
  for (const ball of balls) {
    if (Number.isSafeInteger(ball.seq) && ball.seq > since) {
      eventsBySeq.set(ball.seq, createBallEvent(ball))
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

  for (const event of events) {
    if (!clientState.active) return
    sendEvent(clientState, event)
  }
  const commentaryEvents = Array.from(commentaryBySeq.values())
    .sort((left, right) => left.seq - right.seq)
  for (const event of commentaryEvents) {
    if (!clientState.active) return
    sendCommentaryEvent(clientState, event)
  }

  clientState.pending.clear()
  clientState.pendingCommentary.clear()
  clientState.replaying = false
}

function handleMatchConnection(socket, { matchId, since }) {
  const clientState = {
    socket,
    matchId,
    lastSentSeq: since,
    pending: new Map(),
    pendingCommentary: new Map(),
    replaying: true,
    active: true,
  }

  let clients = clientsByMatch.get(matchId)
  if (!clients) {
    clients = new Set()
    clientsByMatch.set(matchId, clients)
  }
  clients.add(clientState)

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
  if (!clients) return 0

  const event = createBallEvent(ball, match)
  let recipientCount = 0

  for (const clientState of clients) {
    if (!clientState.active || event.seq <= clientState.lastSentSeq) continue

    if (clientState.replaying) {
      clientState.pending.set(event.seq, event)
      recipientCount += 1
    } else if (sendEvent(clientState, event)) {
      recipientCount += 1
    }
  }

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
  if (!clients) return 0

  const event = createCommentaryEvent(commentary)
  let recipientCount = 0

  for (const clientState of clients) {
    if (!clientState.active) continue
    if (clientState.replaying) {
      clientState.pendingCommentary.set(event.seq, event)
      recipientCount += 1
    } else if (sendCommentaryEvent(clientState, event)) {
      recipientCount += 1
    }
  }

  return recipientCount
}

module.exports = {
  handleMatchConnection,
  publishBall,
  publishCommentary,
  validateMatchConnection,
}
