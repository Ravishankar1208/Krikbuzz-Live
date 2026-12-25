const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const mongoose = require('mongoose')
const WebSocket = require('ws')
const Match = require('../src/models/Match')
const Ball = require('../src/models/Ball')
const CommentaryModel = require('../src/models/Commentary')
const socketModule = require('../src/sockets/matchSocket')
const configureWebSocketServer = require('../src/config/socket')
const actualPublishBall = socketModule.publishBall
const commentaryService = require('../src/services/commentaryService')
const actualScheduleCommentaryGeneration = commentaryService.scheduleCommentaryGeneration
commentaryService.scheduleCommentaryGeneration = () => {}
const predictionService = require('../src/services/predictionService')
const actualSchedulePredictionProcessing = predictionService.schedulePredictionProcessing
predictionService.schedulePredictionProcessing = () => {}
test.after(() => {
  commentaryService.scheduleCommentaryGeneration = actualScheduleCommentaryGeneration
  predictionService.schedulePredictionProcessing = actualSchedulePredictionProcessing
})
const { applyDelivery, formatOvers, getDeliveryPosition } = require('../src/services/scoreService')

let publishSpy = () => {}
socketModule.publishBall = (ball, match) => publishSpy(ball, match)
const { createMatchBall, getMatch } = require('../src/controllers/matchController')
const {
  DELIVERY_INTERVAL_MS,
  DEMO_OVERS_PER_INNINGS,
  COMPLETED_RESULT_GRACE_MS,
  cleanupCompletedDemoData,
  createDemoDelivery,
  ensureDemoMatch,
  outcomeWeights,
  runDemoDelivery,
  startDemoSimulator,
  stopDemoSimulator,
} = require('../src/services/demoSimulator')

function createMatch(overrides = {}) {
  return {
    teams: [
      { name: 'Home', shortName: 'H', players: ['H1', 'H2', 'H3', 'H4'] },
      { name: 'Away', shortName: 'A', players: ['A1', 'A2', 'A3', 'A4'] },
    ],
    status: 'live',
    currentInnings: 1,
    currentScore: 0,
    legalBalls: 0,
    wickets: 0,
    overs: 0,
    currentRunRate: 0,
    currentTarget: null,
    oversPerInnings: 2,
    currentBatsman: 'H1',
    nonStriker: 'H2',
    currentBowler: 'A1',
    inningsScores: [],
    ...overrides,
  }
}

test('scores dot balls, runs, boundaries, and extras consistently', () => {
  for (const runs of [0, 1, 2, 3, 4, 6]) {
    const result = applyDelivery(createMatch(), {
      deliveryType: 'normal',
      batterRuns: runs,
      extras: {},
    })
    assert.equal(result.ball.totalRuns, runs)
    assert.equal(result.match.currentScore, runs)
    assert.equal(result.match.legalBalls, 1)
  }

  const bye = applyDelivery(createMatch(), {
    deliveryType: 'bye',
    batterRuns: 0,
    extras: { byes: 2 },
  })
  assert.equal(bye.ball.extras.total, 2)
  assert.equal(bye.ball.totalRuns, 2)
  assert.equal(bye.match.legalBalls, 1)
})

test('wide and no-ball deliveries score extras without consuming a legal ball', () => {
  const wide = applyDelivery(createMatch({ legalBalls: 5 }), {
    deliveryType: 'wide',
    batterRuns: 0,
    extras: { wides: 1 },
  })
  assert.equal(wide.ball.totalRuns, 1)
  assert.equal(wide.match.currentScore, 1)
  assert.equal(wide.match.legalBalls, 5)
  assert.equal(wide.match.overs, 0.5)
  assert.equal(wide.match.currentRunRate, 1.2)

  const noBall = applyDelivery(createMatch({ legalBalls: 5 }), {
    deliveryType: 'no-ball',
    batterRuns: 2,
    extras: { noBalls: 1 },
  })
  assert.equal(noBall.ball.extras.total, 1)
  assert.equal(noBall.ball.totalRuns, 3)
  assert.equal(noBall.match.currentScore, 3)
  assert.equal(noBall.match.legalBalls, 5)
  assert.equal(noBall.match.currentRunRate, 3.6)
})

test('six legal deliveries complete an over and rotate the bowler', () => {
  const result = applyDelivery(createMatch({ legalBalls: 5 }), {
    deliveryType: 'normal',
    batterRuns: 0,
    extras: {},
  })

  assert.equal(result.match.legalBalls, 6)
  assert.equal(result.match.overs, 1)
  assert.equal(result.match.currentBowler, 'A2')
  assert.equal(formatOvers(8), 1.2)
  assert.deepEqual(getDeliveryPosition(5), {
    overIndex: 0,
    legalBallNumber: 6,
    overNumber: 1,
    ballNumber: 6,
  })
  assert.deepEqual(getDeliveryPosition(6), {
    overIndex: 1,
    legalBallNumber: 1,
    overNumber: 2,
    ballNumber: 1,
  })
})

test('commentary is factual, concise, and covers extras and wickets', () => {
  const { createCommentaryText } = commentaryService

  assert.equal(createCommentaryText({
    batter: 'Batter A',
    batterRuns: 0,
    totalRuns: 0,
    extras: {},
  }), 'No runs recorded from Batter A.')
  assert.equal(createCommentaryText({
    batter: 'Batter A',
    batterRuns: 1,
    totalRuns: 2,
    extras: { wides: 1, byes: 1 },
  }), '2 runs recorded, including 1 wide and 1 bye.')
  assert.equal(createCommentaryText({
    batter: 'Batter A',
    batterRuns: 0,
    totalRuns: 0,
    extras: {},
    wicket: { isWicket: true, playerOut: 'Batter A', kind: 'bowled' },
  }), 'Wicket: Batter A is out (bowled).')
})

test('short demo innings progresses and the chase ends at its target', () => {
  const firstInnings = applyDelivery(createMatch({
    currentScore: 18,
    legalBalls: 11,
  }), {
    deliveryType: 'normal',
    batterRuns: 1,
    extras: {},
  })

  assert.equal(firstInnings.match.currentInnings, 2)
  assert.equal(firstInnings.match.currentScore, 0)
  assert.equal(firstInnings.match.currentTarget, 20)
  assert.equal(firstInnings.match.inningsScores.length, 1)
  assert.equal(firstInnings.match.inningsScores[0].runs, 19)

  const chase = applyDelivery(createMatch({
    currentInnings: 2,
    currentScore: 19,
    currentTarget: 20,
    legalBalls: 3,
    currentBatsman: 'A1',
    nonStriker: 'A2',
  }), {
    deliveryType: 'wide',
    batterRuns: 0,
    extras: { wides: 1 },
  })
  assert.equal(chase.match.currentScore, 20)
  assert.equal(chase.match.legalBalls, 3)
  assert.equal(chase.match.status, 'completed')
})

test('wickets increment the innings and select the next batter', () => {
  const result = applyDelivery(createMatch(), {
    deliveryType: 'normal',
    batterRuns: 0,
    extras: {},
    wicket: { isWicket: true, kind: 'bowled', playerOut: 'H1' },
  })

  assert.equal(result.match.wickets, 1)
  assert.equal(result.match.currentBatsman, 'H3')
  assert.equal(result.ball.wicket.isWicket, true)
})

test('demo outcomes use documented weights and generate once per second', () => {
  assert.equal(outcomeWeights.reduce((sum, item) => sum + item.weight, 0), 100)
  assert.equal(createDemoDelivery(() => 0).deliveryType, 'normal')
  assert.equal(createDemoDelivery(() => 0.97).deliveryType, 'no-ball')
  assert.equal(DELIVERY_INTERVAL_MS, 1000)
  assert.equal(DEMO_OVERS_PER_INNINGS, 20)
})

test('demo simulator retries startup after another process holds its lease', async (context) => {
  const originalFindOneAndUpdate = Match.findOneAndUpdate
  const originalSetTimeout = global.setTimeout
  const originalClearTimeout = global.clearTimeout
  const timers = []
  Match.findOneAndUpdate = async (filter) => (
    filter.matchId === 'demo' && filter.$setOnInsert
      ? new Match({ ...createMatch(), matchId: 'demo' })
      : null
  )
  global.setTimeout = (callback, delay) => {
    timers.push({ callback, delay })
    return timers.length
  }
  global.clearTimeout = () => {}

  context.after(async () => {
    await stopDemoSimulator()
    Match.findOneAndUpdate = originalFindOneAndUpdate
    global.setTimeout = originalSetTimeout
    global.clearTimeout = originalClearTimeout
  })

  await startDemoSimulator()
  assert.equal(timers.length, 1)
  assert.equal(timers[0].delay, 5000)
})

test('demo startup does not save an unchanged match document', async (context) => {
  const originalFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallFind = Ball.find
  const originalMatchSave = Match.prototype.save
  const scoredDelivery = applyDelivery(createMatch({ oversPerInnings: 2 }), {
    deliveryType: 'normal',
    batterRuns: 1,
    extras: {},
  })
  const lastBall = {
    matchId: 'demo',
    seq: 1,
    innings: 1,
    deliveryType: 'normal',
    batterRuns: 1,
    extras: {},
    wicket: { isWicket: false },
  }
  const match = new Match({
    ...createMatch({ oversPerInnings: 20 }),
    ...scoredDelivery.match,
    matchId: 'demo',
    lastBallSeq: 1,
  })
  let saveCount = 0
  let upsertOptions
  Match.findOneAndUpdate = async (_filter, _update, options) => {
    upsertOptions = options
    return match
  }
  Ball.find = () => ({
    sort() { return this },
    async lean() { return [lastBall] },
  })
  Match.prototype.save = async function saveStub() {
    saveCount += 1
    return this
  }

  context.after(() => {
    Match.findOneAndUpdate = originalFindOneAndUpdate
    Ball.find = originalBallFind
    Match.prototype.save = originalMatchSave
  })

  await ensureDemoMatch()
  assert.equal(saveCount, 0)
  assert.equal(upsertOptions.timestamps, false)
})

test('completed demo data cleanup preserves history and creates a fresh demo cycle', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalMatchFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallDeleteMany = Ball.deleteMany
  const originalCommentaryDeleteMany = CommentaryModel.deleteMany

  const completed = new Match({
    ...createMatch({
      status: 'completed',
      currentInnings: 2,
      currentScore: 168,
      legalBalls: 120,
      overs: 20,
      inningsScores: [
        { innings: 1, battingTeamIndex: 0, runs: 167, wickets: 6, legalBalls: 120, overs: 20 },
        { innings: 2, battingTeamIndex: 1, runs: 168, wickets: 4, legalBalls: 118, overs: 19.4 },
      ],
      winner: 'Away',
      result: 'Away won by 6 wickets',
    }),
    matchId: 'demo',
    lastBallSeq: 240,
  })

  let resetUpdate
  Match.findOne = () => ({
    lean: async () => completed.toObject(),
  })
  let deletedBalls = false
  let deletedCommentary = false
  Ball.deleteMany = async () => {
    deletedBalls = true
    return { acknowledged: true, deletedCount: 0 }
  }
  CommentaryModel.deleteMany = async () => {
    deletedCommentary = true
    return { acknowledged: true, deletedCount: 0 }
  }
  Match.findOneAndUpdate = async (_filter, update) => {
    resetUpdate = update
    completed.status = 'live'
    completed.currentInnings = 1
    completed.currentScore = 0
    completed.legalBalls = 0
    completed.wickets = 0
    completed.lastBallSeq = 0
    return completed
  }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Match.findOneAndUpdate = originalMatchFindOneAndUpdate
    Ball.deleteMany = originalBallDeleteMany
    CommentaryModel.deleteMany = originalCommentaryDeleteMany
  })

  assert.equal(await cleanupCompletedDemoData(completed), true)
  assert.equal(deletedBalls, false)
  assert.equal(deletedCommentary, false)
  assert.equal(resetUpdate.$set.status, 'live')
  assert.equal(resetUpdate.$set.currentInnings, 1)
  assert.equal(resetUpdate.$set.lastBallSeq, 240)
  assert.equal(resetUpdate.$set.cycleNumber, 2)
})

test('completed demo matches restart as a live cycle without discarding innings summaries', async (context) => {
  const originalFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallFind = Ball.find
  const originalMatchSave = Match.prototype.save
  const match = new Match({
    ...createMatch({
      status: 'completed',
      currentInnings: 2,
      currentScore: 17,
      legalBalls: 12,
      overs: 2,
      currentTarget: 22,
      inningsScores: [
        { innings: 1, battingTeamIndex: 0, runs: 21, wickets: 0, legalBalls: 12, overs: 2 },
        { innings: 2, battingTeamIndex: 1, runs: 17, wickets: 1, legalBalls: 12, overs: 2 },
      ],
    }),
    matchId: 'demo',
    lastBallSeq: 24,
  })

  Match.findOneAndUpdate = async () => match
  Ball.find = () => ({
    sort() { return this },
    async lean() { return [{ seq: 24, innings: 2 }] },
  })
  Match.prototype.save = async function saveStub() {
    await this.validate()
    return this
  }

  context.after(() => {
    Match.findOneAndUpdate = originalFindOneAndUpdate
    Ball.find = originalBallFind
    Match.prototype.save = originalMatchSave
  })

  const activeMatch = await ensureDemoMatch()
  assert.equal(activeMatch.status, 'live')
  assert.equal(activeMatch.currentInnings, 1)
  assert.equal(activeMatch.currentScore, 0)
  assert.equal(activeMatch.legalBalls, 0)
  assert.equal(activeMatch.lastBallSeq, 24)
  assert.equal(activeMatch.inningsScores.length, 2)
  assert.equal(activeMatch.cycleNumber, 2)
  assert.equal(activeMatch.cycleStartSeq, 25)
})

test('demo simulator persists a ball and score before publishing it', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalMatchFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallFindOne = Ball.findOne
  const originalBallSave = Ball.prototype.save
  const persistedBalls = []
  const order = []
  const match = new Match({
    ...createMatch(),
    matchId: 'demo',
    lastBallSeq: 0,
  })
  const matchId = match._id

  Match.findOne = async () => match
  Ball.findOne = () => ({
    sort() { return this },
    select() { return this },
    async lean() {
      const lastBall = persistedBalls[persistedBalls.length - 1]
      return lastBall ? { seq: lastBall.seq } : null
    },
  })
  Ball.prototype.save = async function saveStub() {
    await this.validate()
    order.push('ball')
    persistedBalls.push(this.toObject())
    return this
  }
  Match.findOneAndUpdate = async (_filter, update) => {
    match.set(update.$set)
    match.lastBallSeq = Math.max(match.lastBallSeq, update.$max.lastBallSeq)
    await match.validate()
    order.push('match')
    return match
  }
  publishSpy = (ball, updatedMatch) => {
    assert.equal(ball.matchId, 'demo')
    assert.equal(ball.match.toString(), matchId.toString())
    assert.equal(persistedBalls.at(-1).seq, ball.seq)
    assert.equal(match.lastBallSeq, ball.seq)
    assert.equal(match.currentScore, ball.totalRuns)
    assert.equal(updatedMatch.currentScore, match.currentScore)
    order.push('publish')
  }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Match.findOneAndUpdate = originalMatchFindOneAndUpdate
    Ball.findOne = originalBallFindOne
    Ball.prototype.save = originalBallSave
    publishSpy = () => {}
  })

  const shouldContinue = await runDemoDelivery(() => 0.31)
  assert.equal(shouldContinue, true)
  assert.deepEqual(order, ['ball', 'match', 'publish'])
  assert.equal(persistedBalls[0].seq, 1)
  assert.equal(persistedBalls[0].cycleNumber, 1)
  assert.equal(persistedBalls[0].overIndex, 0)
  assert.equal(persistedBalls[0].legalBallNumber, 1)
  assert.equal(persistedBalls[0].batter, 'H1')
  assert.equal(persistedBalls[0].bowler, 'A1')
})

test('demo simulator preserves a completed second innings before automatic cleanup', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalMatchFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallFindOne = Ball.findOne
  const originalBallSave = Ball.prototype.save
  const persistedBalls = []
  const match = new Match({
    ...createMatch({
      currentInnings: 2,
      currentScore: 19,
      currentTarget: 20,
      legalBalls: 3,
      overs: 0.3,
      inningsScores: [
        { innings: 1, battingTeamIndex: 0, runs: 19, wickets: 0, legalBalls: 12, overs: 2 },
      ],
    }),
    matchId: 'demo',
    lastBallSeq: 0,
  })

  Match.findOne = async () => match
  Ball.findOne = () => ({
    sort() { return this },
    select() { return this },
    async lean() {
      const lastBall = persistedBalls[persistedBalls.length - 1]
      return lastBall ? { seq: lastBall.seq } : null
    },
  })
  Ball.prototype.save = async function saveStub() {
    await this.validate()
    persistedBalls.push(this.toObject())
    return this
  }
  Match.findOneAndUpdate = async (_filter, update) => {
    match.set(update.$set)
    match.lastBallSeq = Math.max(match.lastBallSeq, update.$max.lastBallSeq)
    await match.validate()
    return match
  }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Match.findOneAndUpdate = originalMatchFindOneAndUpdate
    Ball.findOne = originalBallFindOne
    Ball.prototype.save = originalBallSave
    publishSpy = () => {}
  })

  assert.equal(await runDemoDelivery(() => 0.31), true)
  assert.equal(match.status, 'completed')
  assert.equal(match.currentInnings, 2)
  assert.equal(match.currentScore, 20)
  assert.equal(match.cycleNumber, 1)
  assert.equal(match.inningsScores.length, 2)
  assert.equal(persistedBalls[0].innings, 2)
  assert.equal(match.result, 'Away won by 10 wickets')
})

test('demo ball write failure is rolled back and is not broadcast', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalBallFindOne = Ball.findOne
  const originalBallSave = Ball.prototype.save
  const originalBallDeleteOne = Ball.deleteOne
  const originalMatchFindOneAndUpdate = Match.findOneAndUpdate
  const match = new Match({
    ...createMatch(),
    matchId: 'demo',
    lastBallSeq: 10,
  })

  Match.findOne = async () => match
  Ball.findOne = () => ({
    sort() { return this },
    select() { return this },
    lean: async () => ({ seq: 10 }),
  })
  Ball.prototype.save = async function saveStub() {
    await this.validate()
    return this
  }
  let deleted = false
  Ball.deleteOne = async (filter) => {
    deleted = Boolean(filter._id)
    return { deletedCount: 1 }
  }
  Match.findOneAndUpdate = async () => {
    throw new Error('temporary match update failure')
  }
  let published = false
  publishSpy = () => { published = true }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Ball.findOne = originalBallFindOne
    Ball.prototype.save = originalBallSave
    Ball.deleteOne = originalBallDeleteOne
    Match.findOneAndUpdate = originalMatchFindOneAndUpdate
    publishSpy = () => {}
  })

  await assert.rejects(
    runDemoDelivery(() => 0.31),
    (error) => error.ballPersisted === true
  )
  assert.equal(deleted, true)
  assert.equal(published, false)
})

test('demo ball history survives cycle restart and reconnect replay spans cycles', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalBallFind = Ball.find
  let receivedBallFilter

  Match.findOne = () => ({
    select() { return this },
    async lean() {
      return { matchId: 'demo', cycleNumber: 2, cycleStartSeq: 241, status: 'live' }
    },
  })
  Ball.find = (filter) => {
    receivedBallFilter = filter
    return {
      sort() { return this },
      async lean() {
        return [
          { matchId: 'demo', cycleNumber: 1, seq: 240, innings: 2, overNumber: 20 },
          { matchId: 'demo', cycleNumber: 2, seq: 241, innings: 1, overNumber: 1 },
          { matchId: 'demo', cycleNumber: 2, seq: 242, innings: 1, overNumber: 1 },
        ].filter((ball) => ball.seq > filter.seq.$gt)
      },
    }
  }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Ball.find = originalBallFind
  })

  const response = { statusCode: null, body: null, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } }
  const { getMatchBalls } = require('../src/controllers/matchController')
  await getMatchBalls({ params: { id: 'demo' }, query: { since: '239' } }, response, (error) => {
    throw error
  })

  assert.equal(response.statusCode, 200)
  assert.equal(receivedBallFilter.cycleNumber, undefined)
  assert.deepEqual(response.body.balls.map((ball) => ball.seq), [240, 241, 242])
})

test('match details are returned by matchId and missing matches return 404', async (context) => {
  const originalMatchFindOne = Match.findOne
  const expectedMatch = { matchId: 'demo', status: 'live', teams: [] }
  const createResponse = () => ({
    statusCode: 0,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  })

  context.after(() => {
    Match.findOne = originalMatchFindOne
  })

  Match.findOne = (query) => ({
    select() {
      return this
    },
    async lean() {
      return query.matchId === 'demo' ? expectedMatch : null
    },
  })

  const foundResponse = createResponse()
  await getMatch({ params: { id: 'demo' } }, foundResponse, (error) => {
    throw error
  })
  assert.equal(foundResponse.statusCode, 200)
  assert.deepEqual(foundResponse.body, { success: true, match: expectedMatch })

  const missingResponse = createResponse()
  await getMatch({ params: { id: 'unknown' } }, missingResponse, (error) => {
    throw error
  })
  assert.equal(missingResponse.statusCode, 404)
  assert.deepEqual(missingResponse.body, { success: false, message: 'Match not found.' })
})

test('manual ball creation updates the score before publishing the saved ball', async (context) => {
  const originalMatchFindOne = Match.findOne
  const originalMatchFindOneAndUpdate = Match.findOneAndUpdate
  const originalBallFindOne = Ball.findOne
  const originalBallSave = Ball.prototype.save
  const order = []
  let persistedBall = null
  const match = new Match({
    ...createMatch({
      currentInnings: 2,
      currentScore: 19,
      currentTarget: 20,
      inningsScores: [
        { innings: 1, battingTeamIndex: 0, runs: 19, wickets: 0, legalBalls: 12, overs: 2 },
      ],
    }),
    matchId: 'demo',
    lastBallSeq: 0,
  })

  Match.findOne = async () => match
  Ball.findOne = () => ({
    sort() { return this },
    select() { return this },
    async lean() { return persistedBall ? { seq: persistedBall.seq } : null },
  })
  Ball.prototype.save = async function saveStub() {
    await this.validate()
    order.push('ball')
    persistedBall = this
    return this
  }
  Match.findOneAndUpdate = async (_filter, update) => {
    match.set(update.$set)
    match.lastBallSeq = Math.max(match.lastBallSeq, update.$max.lastBallSeq)
    await match.validate()
    order.push('match')
    return match
  }
  publishSpy = (ball, updatedMatch) => {
    assert.equal(ball.seq, 1)
    assert.equal(match.currentScore, 20)
    assert.equal(match.status, 'completed')
    assert.equal(match.winner, 'Away')
    assert.equal(match.result, 'Away won by 10 wickets')
    assert.ok(match.completedAt instanceof Date)
    assert.equal(updatedMatch.currentScore, 20)
    order.push('publish')
  }

  context.after(() => {
    Match.findOne = originalMatchFindOne
    Match.findOneAndUpdate = originalMatchFindOneAndUpdate
    Ball.findOne = originalBallFindOne
    Ball.prototype.save = originalBallSave
    publishSpy = () => {}
  })

  const response = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
  await createMatchBall({
    params: { id: 'demo' },
    body: {
      seq: 1,
      innings: 2,
      batterRuns: 1,
      extras: {},
      totalRuns: 1,
      deliveryType: 'normal',
    },
  }, response, (error) => {
    if (error) throw error
  })

  assert.equal(response.statusCode, 201)
  assert.equal(response.body.ball.totalRuns, 1)
  assert.deepEqual(order, ['ball', 'match', 'publish'])

  const duplicateResponse = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
  await createMatchBall({
    params: { id: 'demo' },
    body: {
      seq: 1,
      innings: 2,
      batterRuns: 1,
      extras: {},
      totalRuns: 1,
      deliveryType: 'normal',
    },
  }, duplicateResponse, (error) => {
    if (error) throw error
  })
  assert.equal(duplicateResponse.statusCode, 409)
  assert.deepEqual(order, ['ball', 'match', 'publish'])
})

test('50 WebSocket clients receive the same published ball with measured latency', async (context) => {
  const originalMatchExists = Match.exists
  const originalBallFind = Ball.find
  const originalCommentaryFind = CommentaryModel.find
  const server = http.createServer()
  configureWebSocketServer(server)
  const clients = []

  Match.exists = async ({ matchId }) => matchId === 'demo' ? { _id: 'demo' } : null
  Ball.find = () => ({
    sort() { return this },
    async lean() { return [] },
  })
  CommentaryModel.find = () => ({
    sort() { return this },
    async lean() { return [] },
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  context.after(async () => {
    for (const client of clients) client.socket.terminate()
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    Match.exists = originalMatchExists
    Ball.find = originalBallFind
    CommentaryModel.find = originalCommentaryFind
  })

  for (let index = 0; index < 50; index += 1) {
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=demo&since=10`)
    const client = { socket, latencies: [] }
    socket.on('message', (raw) => {
      const event = JSON.parse(raw.toString())
      if (
        event.type === 'ball' &&
        event.seq === 11 &&
        Number.isSafeInteger(event.publishedAtMs)
      ) {
        client.latencies.push(Math.max(0, Date.now() - event.publishedAtMs))
      }
    })
    clients.push(client)
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
  }

  await new Promise((resolve) => setTimeout(resolve, 100))

  const recipientCount = actualPublishBall({
    matchId: 'demo',
    seq: 11,
    batterRuns: 1,
  }, {
    matchId: 'demo',
    status: 'live',
    lastBallSeq: 11,
  })
  assert.equal(recipientCount, 50)

  const deadline = Date.now() + 2000
  while (
    clients.some((client) => client.latencies.length === 0) &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  assert.equal(clients.filter((client) => client.latencies.length === 1).length, 50)
  const latencies = clients.flatMap((client) => client.latencies).sort((left, right) => left - right)
  const percentile = (value) => latencies[
    Math.min(latencies.length - 1, Math.max(0, Math.ceil((value / 100) * latencies.length) - 1))
  ]

  console.log(JSON.stringify({
    websocketLatency: {
      clients: 50,
      p50Ms: percentile(50),
      p95Ms: percentile(95),
      maxMs: Math.max(...latencies),
    },
  }))
  assert.ok(percentile(95) < 1000)
  assert.ok(Math.max(...latencies) < 1000)
})

test('WebSocket replay is ordered and live events stay match-scoped across replay', async (context) => {
  const originalMatchExists = Match.exists
  const originalBallFind = Ball.find
  const originalCommentaryFind = CommentaryModel.find
  const server = http.createServer()
  configureWebSocketServer(server)
  const clients = []
  const balls = [
    { matchId: 'demo', seq: 2, cycleNumber: 2, batterRuns: 2 },
    { matchId: 'demo', seq: 1, cycleNumber: 2, batterRuns: 1 },
  ]
  const commentaryEntries = [
    { matchId: 'demo', seq: 2, innings: 1, overNumber: 1, ballNumber: 2, status: 'ready', text: 'Two runs recorded.' },
  ]
  let delayNextReplay = false
  let releaseDelayedReplay
  const delayedReplay = new Promise((resolve) => {
    releaseDelayedReplay = resolve
  })

  Match.exists = async ({ matchId }) => (
    matchId === 'demo' || matchId === 'other' ? { _id: matchId } : null
  )
  Ball.find = ({ matchId, seq }) => {
    const snapshot = balls
      .filter((ball) => ball.matchId === matchId && ball.seq > seq.$gt)
      .sort((left, right) => left.seq - right.seq)
    const shouldDelay = matchId === 'demo' && delayNextReplay
    delayNextReplay = false

    return {
      sort() { return this },
      async lean() {
        if (shouldDelay) await delayedReplay
        return snapshot
      },
    }
  }
  CommentaryModel.find = ({ matchId, seq }) => ({
    sort() { return this },
    async lean() {
      return commentaryEntries
        .filter((entry) => entry.matchId === matchId && entry.seq >= seq.$gte)
        .sort((left, right) => left.seq - right.seq)
    },
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const createClient = async (path) => {
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}${path}`)
    const client = { socket, events: [] }
    socket.on('message', (message) => client.events.push(JSON.parse(message.toString())))
    clients.push(client)
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    return client
  }
  const waitForCount = async (client, count) => {
    const deadline = Date.now() + 2000
    while (client.events.length < count && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.ok(client.events.length >= count, `expected ${count} WebSocket events`)
    return client.events.slice(0, count)
  }

  context.after(async () => {
    for (const client of clients) client.socket.terminate()
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve))
    }
    Match.exists = originalMatchExists
    Ball.find = originalBallFind
    CommentaryModel.find = originalCommentaryFind
  })

  const demoClient = await createClient('/ws?matchId=demo')
  const otherClient = await createClient('/ws?matchId=other')
  const replay = await waitForCount(demoClient, 2)
  assert.deepEqual(replay.map((event) => event.seq), [1, 2])
  assert.ok(replay.every((event) => event.type === 'ball' && event.ball.seq === event.seq))

  await assert.rejects(
    socketModule.validateMatchConnection('/ws?matchId=missing'),
    (error) => error.statusCode === 404
  )
  await assert.rejects(
    socketModule.validateMatchConnection('/ws?matchId=demo&since=-1'),
    (error) => error.statusCode === 400
  )

  await new Promise((resolve) => setTimeout(resolve, 20))
  balls.push({ matchId: 'demo', seq: 3, batterRuns: 3 })
  const scoreSnapshot = {
    matchId: 'demo',
    status: 'live',
    currentInnings: 1,
    currentScore: 3,
    legalBalls: 3,
    wickets: 0,
    overs: 0.3,
    currentRunRate: 6,
    lastBallSeq: 3,
  }
  assert.equal(actualPublishBall({ matchId: 'demo', seq: 3, batterRuns: 3 }, scoreSnapshot), 1)
  await waitForCount(demoClient, 3)
  assert.equal(actualPublishBall({ matchId: 'demo', seq: 3, batterRuns: 3 }, scoreSnapshot), 0)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(demoClient.events.filter((event) => event.type === 'ball' && event.seq === 3).length, 1)
  assert.deepEqual(
    demoClient.events.find((event) => event.type === 'ball' && event.seq === 3).score,
    scoreSnapshot
  )
  assert.equal(otherClient.events.length, 0)

  delayNextReplay = true
  const reconnectingClient = await createClient('/ws?matchId=demo&since=2')
  await new Promise((resolve) => setTimeout(resolve, 20))
  balls.push({ matchId: 'demo', seq: 4, batterRuns: 4 })
  actualPublishBall({ matchId: 'demo', seq: 4, batterRuns: 4 })
  releaseDelayedReplay()

  const reconnectEvents = await waitForCount(reconnectingClient, 3)
  assert.deepEqual(reconnectEvents.slice(0, 2).map((event) => event.seq), [3, 4])
  assert.deepEqual(reconnectEvents[2], {
    type: 'commentary',
    seq: 2,
    commentary: commentaryEntries[0],
  })
  assert.equal(
    new Set(reconnectEvents.filter((event) => event.type === 'ball').map((event) => event.seq)).size,
    2
  )
})
