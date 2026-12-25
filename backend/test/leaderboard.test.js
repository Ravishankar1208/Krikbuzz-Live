const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const mongoose = require('mongoose')
const jwt = require('jsonwebtoken')
const app = require('../src/app')
const Ball = require('../src/models/Ball')
const Match = require('../src/models/Match')
const Prediction = require('../src/models/Prediction')
const User = require('../src/models/User')
const predictionService = require('../src/services/predictionService')
const socketModule = require('../src/sockets/matchSocket')
const WebSocket = require('ws')
const { EventEmitter } = require('node:events')

function stub(context, target, key, implementation) {
  const original = target[key]
  target[key] = implementation
  context.after(() => {
    target[key] = original
  })
}

function pipelineStub(context, rows) {
  let pipeline
  stub(context, Prediction, 'aggregate', async (stages) => {
    pipeline = stages
    return rows
  })
  return () => pipeline
}

function serverFor(context) {
  const server = http.createServer(app)
  const listening = new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(async () => {
    await listening
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  })
  return { server, listening }
}

async function request(server, path, token) {
  await new Promise((resolve) => {
    if (server.listening) resolve()
    else server.once('listening', resolve)
  })
  return new Promise((resolve, reject) => {
    const req = http.get({
      hostname: '127.0.0.1',
      port: server.address().port,
      path,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => resolve({
        status: res.statusCode,
        body: JSON.parse(body),
      }))
    })
    req.on('error', reject)
  })
}

function authenticateApiTest(context) {
  const previousSecret = process.env.JWT_SECRET
  const secret = 'leaderboard-test-secret-that-is-long-enough'
  process.env.JWT_SECRET = secret
  context.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousSecret
  })

  const userId = new mongoose.Types.ObjectId()
  stub(context, User, 'findById', async () => ({
    _id: userId,
    isEmailVerified: true,
    role: 'user',
  }))
  return {
    userId,
    token: jwt.sign({ sub: userId.toString() }, secret),
  }
}

const rows = [
  {
    userId: new mongoose.Types.ObjectId(),
    username: 'Top scorer',
    totalPoints: 23,
    correctPredictions: 2,
    totalPredictions: 3,
    accuracyPercentage: 66.7,
  },
  {
    userId: new mongoose.Types.ObjectId(),
    username: 'Tie breaker',
    totalPoints: 23,
    correctPredictions: 1,
    totalPredictions: 2,
    accuracyPercentage: 50,
  },
  {
    userId: new mongoose.Types.ObjectId(),
    username: 'Third place',
    totalPoints: 10,
    correctPredictions: 1,
    totalPredictions: 4,
    accuracyPercentage: 25,
  },
]

test('overall leaderboard aggregates only scored predictions and uses stable ranking tie-breaks', async (context) => {
  const getPipeline = pipelineStub(context, rows)
  const leaderboard = await predictionService.getOverallLeaderboard()
  const pipeline = getPipeline()
  const matchStage = pipeline.find((stage) => stage.$match)
  const group = pipeline.find((stage) => stage.$group).$group
  const lookup = pipeline.find((stage) => stage.$lookup).$lookup
  const accuracy = pipeline.find((stage) => stage.$addFields).$addFields.accuracyPercentage
  const sort = pipeline.find((stage) => stage.$sort).$sort

  assert.deepEqual(matchStage.$match, { status: 'scored' })
  assert.equal(group._id, '$userId')
  assert.deepEqual(group.totalPoints, { $sum: { $ifNull: ['$points', 0] } })
  assert.deepEqual(group.correctPredictions.$sum.$cond, [
    { $eq: ['$points', 10] },
    1,
    0,
  ])
  assert.deepEqual(group.totalPredictions, { $sum: 1 })
  assert.deepEqual(lookup.pipeline[1], { $project: { _id: 0, name: 1 } })
  assert.deepEqual(accuracy, {
    $round: [
      {
        $multiply: [
          { $divide: ['$correctPredictions', '$totalPredictions'] },
          100,
        ],
      },
      1,
    ],
  })
  assert.deepEqual(sort, {
    totalPoints: -1,
    correctPredictions: -1,
    accuracyPercentage: -1,
    _id: 1,
  })
  assert.deepEqual(leaderboard.map((entry) => entry.rank), [1, 2, 3])
  assert.deepEqual(leaderboard.map((entry) => entry.userId), rows.map((row) => row.userId.toString()))
})

test('match leaderboard scopes scored predictions to the match across cycles and innings', async (context) => {
  const getPipeline = pipelineStub(context, rows)
  stub(context, Match, 'exists', async (filter) => (
    filter.matchId === 'demo' ? { _id: 'demo-match' } : null
  ))

  const leaderboard = await predictionService.getMatchLeaderboard('demo')
  const matchFilter = getPipeline().find((stage) => stage.$match).$match

  assert.deepEqual(matchFilter, { status: 'scored', matchId: 'demo' })
  assert.equal(leaderboard.length, rows.length)
  assert.equal(leaderboard[0].totalPoints, 23)
})

test('prediction indexes preserve per-cycle uniqueness and support both leaderboard filters', () => {
  const indexes = Prediction.schema.indexes()
  assert.ok(indexes.some(([keys, options]) => (
    options.unique &&
    keys.userId === 1 &&
    keys.matchId === 1 &&
    keys.cycleNumber === 1 &&
    keys.innings === 1 &&
    keys.overNumber === 1
  )))
  assert.ok(indexes.some(([keys]) => (
    keys.status === 1 && keys.userId === 1 && keys.points === 1
  )))
  assert.ok(indexes.some(([keys]) => (
    keys.matchId === 1 && keys.status === 1 && keys.userId === 1 && keys.points === 1
  )))
})

test('empty leaderboard returns an empty list', async (context) => {
  pipelineStub(context, [])
  assert.deepEqual(await predictionService.getOverallLeaderboard(), [])
})

test('match filter options return clean independent distinct values', async (context) => {
  const { server } = serverFor(context)
  stub(context, Match, 'distinct', async (field) => {
    if (field === 'teams.name') return [' India ', '', null, 'Australia', 'India']
    if (field === 'tournament') return ['Border-Gavaskar', null, '']
    if (field === 'seriesName') return ['Border-Gavaskar', 'World Cup']
    if (field === 'format') return ['Test', 'T20', null, '']
    return []
  })

  const response = await request(server, '/api/matches/filter-options')
  assert.equal(response.status, 200)
  assert.deepEqual(response.body.teams, ['Australia', 'India'])
  assert.deepEqual(response.body.tournaments, ['Border-Gavaskar', 'World Cup'])
  assert.deepEqual(response.body.formats, ['T20', 'Test'])
})

test('public match listing returns the response shape used by the selector', async (context) => {
  const { server } = serverFor(context)
  let sortOptions
  stub(context, Match, 'find', () => ({
    select() {
      return this
    },
    sort(options) {
      sortOptions = options
      return this
    },
    skip() {
      return this
    },
    limit() {
      return this
    },
    async lean() {
      return [{
        matchId: 'demo',
        teams: [{ name: 'Falcons' }, { name: 'Titans' }],
        status: 'live',
        currentInnings: 1,
        currentScore: 12,
        legalBalls: 6,
        wickets: 0,
      }]
    },
  }))

  const response = await request(server, '/api/matches')
  assert.equal(response.status, 200)
  assert.equal(response.body.success, true)
  assert.equal(response.body.matches[0].matchId, 'demo')
  assert.equal(response.body.matches[0].status, 'live')
  assert.deepEqual(sortOptions, { startingAt: 1, _id: 1 })
})

test('match listing uses provider-aware sorting and status separation', async (context) => {
  const { server } = serverFor(context)
  const sorts = {}
  stub(context, Match, 'find', (filter) => ({
    select() { return this },
    sort(options) {
      sorts[String(filter.status)] = options
      return this
    },
    skip() { return this },
    limit() { return this },
    async lean() { return [] },
  }))

  await request(server, '/api/matches?status=upcoming')
  await request(server, '/api/matches?status=completed')
  await request(server, '/api/matches?status=live')

  assert.deepEqual(sorts.upcoming, { startingAt: 1, _id: 1 })
  assert.deepEqual(sorts.completed, { completedAt: -1, startingAt: -1, _id: -1 })
  assert.deepEqual(sorts.live, { startingAt: -1, _id: -1 })
})

test('live Sportmonks fixture appears in Matches live listing with the same match ID', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  process.env.MATCH_DATA_MODE = 'real'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
  })

  let receivedFilter
  stub(context, Match, 'find', (filter) => {
    if (!filter.matchId) receivedFilter = filter
    return {
      select() { return this },
      sort() { return this },
      skip() { return this },
      limit() { return this },
      async lean() {
        return [{
          matchId: 'sportmonks-71111',
          provider: 'sportmonks',
          providerFixtureId: 71111,
          teams: [{ name: 'India' }, { name: 'Sri Lanka' }],
          status: 'live',
          currentInnings: 2,
          currentScore: 89,
          wickets: 5,
          overs: 12,
          legalBalls: 72,
          inningsScores: [
            { innings: 1, battingTeamIndex: 0, runs: 191, wickets: 8, overs: 20, legalBalls: 120 },
            { innings: 2, battingTeamIndex: 1, runs: 89, wickets: 5, overs: 12, legalBalls: 72 },
          ],
        }]
      },
    }
  })

  const response = await request(server, '/api/matches?status=live&limit=50')
  assert.equal(response.status, 200)
  assert.equal(receivedFilter.status, 'live')
  assert.equal(response.body.matches[0].matchId, 'sportmonks-71111')
  assert.equal(response.body.matches[0].status, 'live')
  assert.equal(response.body.matches[0].provider, 'sportmonks')
  assert.equal(response.body.matches[0].currentScore, 89)
  assert.equal(response.body.matches[0].wickets, 5)
  assert.equal(response.body.matches[0].overs, 12)
})

test('real live listing applies provider and status filters before pagination', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  process.env.MATCH_DATA_MODE = 'real'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
  })
  let receivedFilter
  stub(context, Match, 'find', (filter) => {
    receivedFilter = filter
    return {
      select() { return this },
      sort() { return this },
      skip() { return this },
      limit() { return this },
      async lean() {
        return filter.provider === 'sportmonks'
          ? [{ matchId: 'sportmonks-real-1', provider: 'sportmonks', status: 'live', teams: [], currentScore: 10 }]
          : []
      },
    }
  })

  const response = await request(server, '/api/matches?status=live&limit=50&page=1')
  assert.equal(response.status, 200)
  assert.equal(receivedFilter.status, 'live')
  assert.equal(receivedFilter.provider, 'sportmonks')
  assert.equal(response.body.matches[0].matchId, 'sportmonks-real-1')
})

test('demo live fixture is only used as fallback when no real live fixture exists', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  process.env.MATCH_DATA_MODE = 'real'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
  })
  let queries = []
  stub(context, Match, 'find', (filter) => ({
    select() { return this },
    sort() { return this },
    skip() { return this },
    limit() { return this },
    async lean() {
      queries.push(filter)
      return filter.matchId === 'demo'
        ? [{ matchId: 'demo', provider: null, status: 'live', teams: [], currentScore: 12 }]
        : []
    },
  }))

  const response = await request(server, '/api/matches?status=live&limit=50&page=1')
  assert.equal(response.status, 200)
  assert.equal(queries[0].provider, 'sportmonks')
  assert.equal(queries[1].matchId, 'demo')
  assert.equal(response.body.matches[0].matchId, 'demo')
})

test('default real listing adds demo live fallback and de-duplicates it', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  process.env.MATCH_DATA_MODE = 'real'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
  })

  stub(context, Match, 'find', (filter) => ({
    select() { return this },
    sort() { return this },
    skip() { return this },
    limit() { return this },
    async lean() {
      if (filter.matchId === 'demo') {
        return [{
          matchId: 'demo',
          status: 'live',
          provider: null,
          teams: [{ name: 'Harbour Hawks' }, { name: 'Metro Strikers' }],
          currentScore: 146,
          wickets: 3,
          overs: 15,
        }]
      }
      return [{
        matchId: 'sportmonks-completed',
        status: 'completed',
        provider: 'sportmonks',
        teams: [{ name: 'India' }, { name: 'West Indies' }],
      }]
    },
  }))

  const response = await request(server, '/api/matches')
  assert.equal(response.status, 200)
  assert.equal(response.body.matches[0].matchId, 'demo')
  assert.equal(response.body.matches[0].status, 'live')
  assert.equal(new Set(response.body.matches.map((match) => match.matchId)).size, response.body.matches.length)
})

test('default real listing excludes demo records and old completed fixtures', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  const originalRecentDays = process.env.SPORTMONKS_RECENT_DAYS
  process.env.MATCH_DATA_MODE = 'real'
  process.env.SPORTMONKS_RECENT_DAYS = '90'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
    if (originalRecentDays === undefined) delete process.env.SPORTMONKS_RECENT_DAYS
    else process.env.SPORTMONKS_RECENT_DAYS = originalRecentDays
  })

  let receivedFilter
  stub(context, Match, 'find', (filter) => {
    if (!filter.matchId) receivedFilter = filter
    return {
      select() { return this },
      sort() { return this },
      skip() { return this },
      limit() { return this },
      async lean() { return [] },
    }
  })

  const response = await request(server, '/api/matches')
  assert.equal(response.status, 200)
  assert.equal(receivedFilter.provider, 'sportmonks')
  assert.equal(receivedFilter.status, undefined)
  assert.equal(Array.isArray(receivedFilter.$and), true)
  const recentBranch = receivedFilter.$and.find((entry) => entry.$or)
  assert.ok(recentBranch.$or.some((branch) => branch.completedAt?.$gte instanceof Date))
  assert.ok(recentBranch.$or.some((branch) => branch.completedAt === null))
})

test('upcoming and recent listings use real Sportmonks fixtures only', async (context) => {
  const { server } = serverFor(context)
  const originalMode = process.env.MATCH_DATA_MODE
  const originalRecentDays = process.env.SPORTMONKS_RECENT_DAYS
  process.env.MATCH_DATA_MODE = 'real'
  process.env.SPORTMONKS_RECENT_DAYS = '90'
  context.after(() => {
    process.env.MATCH_DATA_MODE = originalMode
    if (originalRecentDays === undefined) delete process.env.SPORTMONKS_RECENT_DAYS
    else process.env.SPORTMONKS_RECENT_DAYS = originalRecentDays
  })

  const filters = {}
  stub(context, Match, 'find', (filter) => ({
    select() { return this },
    sort(options) {
      filters[String(filter.status)] = { filter, options }
      return this
    },
    skip() { return this },
    limit() { return this },
    async lean() { return [] },
  }))

  await request(server, '/api/matches?status=upcoming&limit=20&page=1')
  await request(server, '/api/matches?status=completed&limit=20&page=1')

  assert.equal(filters.upcoming.filter.provider, 'sportmonks')
  assert.equal(filters.upcoming.options.startingAt, 1)
  assert.equal(filters.completed.filter.provider, 'sportmonks')
  assert.equal(filters.completed.options.completedAt, -1)
  assert.equal(filters.completed.options.startingAt, -1)
  const completedDateBranch = filters.completed.filter.$and.find((entry) => entry.$or)
  assert.ok(completedDateBranch.$or.some((branch) => branch.completedAt?.$gte instanceof Date))
  assert.ok(completedDateBranch.$or.some((branch) => branch.completedAt === null))
})

test('match leaderboard returns not found for unknown match IDs', async (context) => {
  stub(context, Match, 'exists', async () => null)
  let aggregated = false
  stub(context, Prediction, 'aggregate', async () => {
    aggregated = true
    return []
  })

  await assert.rejects(
    predictionService.getMatchLeaderboard('not-a-match'),
    (error) => error.statusCode === 404
  )
  assert.equal(aggregated, false)
  await assert.rejects(
    predictionService.getMatchLeaderboard('  '),
    (error) => error.statusCode === 400
  )
})

test('leaderboard APIs require authentication and return the documented response shape', async (context) => {
  const { server } = serverFor(context)
  const unauthenticatedOverall = await request(server, '/api/leaderboard/overall')
  const unauthenticatedMatch = await request(server, '/api/predictions/demo/leaderboard')
  assert.equal(unauthenticatedOverall.status, 401)
  assert.equal(unauthenticatedMatch.status, 401)

  const { token } = authenticateApiTest(context)
  pipelineStub(context, rows)
  stub(context, Match, 'exists', async () => ({ _id: 'demo-match' }))

  const overall = await request(server, '/api/leaderboard/overall', token)
  const matchwise = await request(server, '/api/predictions/demo/leaderboard', token)
  assert.equal(overall.status, 200)
  assert.equal(matchwise.status, 200)
  assert.equal(overall.body.success, true)
  assert.equal(matchwise.body.success, true)
  assert.equal(overall.body.leaderboard.length, rows.length)
  assert.equal(matchwise.body.leaderboard.length, rows.length)
  assert.equal(overall.body.leaderboard[0].rank, 1)
  assert.equal(overall.body.leaderboard[0].accuracyPercentage, 66.7)
})

test('leaderboard score notifications are authenticated and emitted only after a score changes', async (context) => {
  const previousSecret = process.env.JWT_SECRET
  const secret = 'leaderboard-websocket-test-secret-long-enough'
  process.env.JWT_SECRET = secret
  context.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousSecret
  })
  const userId = new mongoose.Types.ObjectId()
  stub(context, User, 'findById', () => ({
    select() {
      return this
    },
    async lean() {
      return { _id: userId, role: 'user', isEmailVerified: true }
    },
  }))
  const token = jwt.sign({ sub: userId.toString() }, secret)
  const connection = await socketModule.validateMatchConnection(
    '/ws?channels=leaderboard&since=0',
    { authorization: `Bearer ${token}` }
  )
  assert.equal(connection.matchId, null)
  assert.deepEqual(connection.channels, ['leaderboard'])
  await assert.rejects(
    socketModule.validateMatchConnection('/ws?channels=leaderboard'),
    (error) => error.statusCode === 401
  )

  const socket = new EventEmitter()
  const events = []
  socket.readyState = WebSocket.OPEN
  socket.send = (message, callback) => {
    events.push(JSON.parse(message))
    callback?.()
  }
  socket.terminate = () => {
    socket.readyState = WebSocket.CLOSED
  }
  socketModule.handleMatchConnection(socket, connection)
  context.after(() => socket.emit('close'))

  let predictionStatus = 'locked'
  stub(context, Match, 'exists', async () => ({ _id: 'demo-match' }))
  stub(context, Ball, 'aggregate', async () => ([
    { actualRuns: 8, legalBalls: 6 },
  ]))
  stub(context, Prediction, 'find', () => ({
    select() {
      return this
    },
    async lean() {
      return predictionStatus === 'scored'
        ? []
        : [{ _id: 'prediction-id', predictedBucket: '6-10' }]
    },
  }))
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    assert.equal(predictionStatus, 'locked')
    assert.equal(operations.length, 1)
    assert.deepEqual(operations[0].updateOne.update.$set, {
      status: 'scored',
      actualRuns: 8,
      points: 10,
    })
    assert.equal(events.length, 0)
    predictionStatus = 'scored'
    return { modifiedCount: 1 }
  })

  const identity = {
    matchId: 'demo',
    cycleNumber: 3,
    innings: 2,
    overNumber: 1,
  }
  assert.equal((await predictionService.scoreCompletedOver(identity)).scored, 1)
  assert.equal((await predictionService.scoreCompletedOver(identity)).scored, 0)
  assert.equal(events.length, 1)
  assert.deepEqual(events[0], {
    type: 'leaderboard.updated',
    matchId: 'demo',
    cycleNumber: 3,
    innings: 2,
    overNumber: 1,
  })
})
