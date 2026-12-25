const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const mongoose = require('mongoose')
const app = require('../src/app')
const Ball = require('../src/models/Ball')
const Match = require('../src/models/Match')
const Prediction = require('../src/models/Prediction')
const predictionService = require('../src/services/predictionService')

function stub(context, target, key, implementation) {
  const original = target[key]
  target[key] = implementation
  context.after(() => {
    target[key] = original
  })
}

function matchQuery(match) {
  return {
    select() {
      return this
    },
    lean: async () => match,
  }
}

function predictionQuery(predictions) {
  return {
    select() {
      return this
    },
    lean: async () => predictions,
  }
}

function stubPredictionStore(context, predictions, overStats) {
  stub(context, Prediction, 'find', (filter) => ({
    select() {
      return this
    },
    lean: async () => predictions.filter((prediction) => (
      prediction.matchId === filter.matchId &&
      prediction.cycleNumber === filter.cycleNumber &&
      (filter.innings == null || prediction.innings === filter.innings) &&
      ['pending', 'locked'].includes(prediction.status)
    )),
  }))
  stub(context, Ball, 'aggregate', async (pipeline) => {
    const matchFilter = pipeline[0].$match
    if (pipeline[1].$group._id === null) {
      const over = overStats.find((entry) => (
        entry._id.innings === matchFilter.innings &&
        entry._id.overNumber === matchFilter.overNumber
      ))
      return over ? [{
        actualRuns: over.actualRuns,
        legalBalls: over.legalBalls,
      }] : []
    }
    return overStats.filter((entry) => (
      matchFilter.innings == null || entry._id.innings === matchFilter.innings
    ))
  })
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    let modifiedCount = 0
    for (const operation of operations) {
      const prediction = predictions.find(({ _id }) => _id === operation.updateOne.filter._id)
      if (!prediction || !['pending', 'locked'].includes(prediction.status)) continue
      Object.assign(prediction, operation.updateOne.update.$set)
      modifiedCount += 1
    }
    return { modifiedCount }
  })
}

function exampleMatch(overrides = {}) {
  return {
    matchId: 'demo',
    status: 'live',
    currentInnings: 1,
    oversPerInnings: 2,
    cycleNumber: 3,
    cycleStartSeq: 50,
    ...overrides,
  }
}

test('prediction schema enforces one entry per user, match, cycle, innings, and over', () => {
  const predictionIndex = Prediction.schema.indexes().find(([, options]) => options.unique)
  assert.deepEqual(predictionIndex[0], {
    userId: 1,
    matchId: 1,
    cycleNumber: 1,
    innings: 1,
    overNumber: 1,
  })

  const ballIndexes = Ball.schema.indexes()
  assert.ok(ballIndexes.some(([keys, options]) => (
    keys.matchId === 1 && keys.seq === 1 && options.unique
  )))
})

test('submits a valid prediction with the server-derived cycle number', async (context) => {
  let created
  let existenceChecks = 0
  const existenceFilters = []
  stub(context, Match, 'findOne', () => matchQuery(exampleMatch()))
  stub(context, Ball, 'exists', async (filter) => {
    existenceChecks += 1
    existenceFilters.push(filter)
    return null
  })
  stub(context, Prediction, 'create', async (data) => {
    created = data
    return { ...data, _id: 'prediction-id' }
  })

  const prediction = await predictionService.submitPrediction({
    userId: new mongoose.Types.ObjectId(),
    matchId: 'demo',
    innings: 1,
    overNumber: 2,
    predictedBucket: '6-10',
  })

  assert.equal(prediction._id, 'prediction-id')
  assert.equal(created.cycleNumber, 3)
  assert.equal(created.status, 'pending')
  assert.equal(created.points, 0)
  assert.equal(existenceChecks, 2)
  assert.equal(existenceFilters[0].seq.$gte, 50)
  assert.equal(existenceFilters[0].cycleNumber, 3)
})

test('rejects invalid buckets and duplicate predictions', async (context) => {
  stub(context, Match, 'findOne', () => matchQuery(exampleMatch()))
  stub(context, Ball, 'exists', async () => null)

  await assert.rejects(
    predictionService.submitPrediction({
      userId: 'user-id',
      matchId: 'demo',
      innings: 1,
      overNumber: 1,
      predictedBucket: '7-9',
    }),
    (error) => error.statusCode === 400
  )

  stub(context, Prediction, 'create', async () => {
    const error = new Error('Duplicate key')
    error.code = 11000
    throw error
  })
  await assert.rejects(
    predictionService.submitPrediction({
      userId: 'user-id',
      matchId: 'demo',
      innings: 1,
      overNumber: 1,
      predictedBucket: '0-5',
    }),
    (error) => error.statusCode === 409
  )
})

test('rejects a prediction after the target over has started', async (context) => {
  stub(context, Match, 'findOne', () => matchQuery(exampleMatch()))
  stub(context, Ball, 'exists', async () => ({ _id: 'existing-ball' }))
  stub(context, Prediction, 'create', async () => {
    assert.fail('A prediction must not be created after the over starts.')
  })

  await assert.rejects(
    predictionService.submitPrediction({
      userId: 'user-id',
      matchId: 'demo',
      innings: 1,
      overNumber: 1,
      predictedBucket: '0-5',
    }),
    (error) => error.statusCode === 409
  )
})

test('removes a concurrent prediction if its over starts during submission', async (context) => {
  let existenceChecks = 0
  let removedPredictionId
  stub(context, Match, 'findOne', () => matchQuery(exampleMatch()))
  stub(context, Ball, 'exists', async () => {
    existenceChecks += 1
    return existenceChecks === 1 ? null : { _id: 'started-ball' }
  })
  stub(context, Prediction, 'create', async () => ({ _id: 'racing-prediction' }))
  stub(context, Prediction, 'deleteOne', async (filter) => {
    removedPredictionId = filter._id
    return { deletedCount: 1 }
  })

  await assert.rejects(
    predictionService.submitPrediction({
      userId: 'user-id',
      matchId: 'demo',
      innings: 1,
      overNumber: 1,
      predictedBucket: '0-5',
    }),
    (error) => error.statusCode === 409
  )
  assert.equal(removedPredictionId, 'racing-prediction')
})

test('scores exact, adjacent, and incorrect buckets once using stored over runs', async (context) => {
  const predictions = [
    { _id: 'exact', predictedBucket: '0-5', status: 'locked' },
    { _id: 'adjacent', predictedBucket: '6-10', status: 'locked' },
    { _id: 'incorrect', predictedBucket: '11+', status: 'locked' },
  ]
  let aggregateCalls = 0
  stub(context, Ball, 'aggregate', async () => {
    aggregateCalls += 1
    return [{ actualRuns: 4, legalBalls: 6 }]
  })
  stub(context, Prediction, 'find', () => predictionQuery(
    predictions.filter(({ status }) => status !== 'scored')
  ))
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    let modifiedCount = 0
    for (const operation of operations) {
      const prediction = predictions.find(({ _id }) => _id === operation.updateOne.filter._id)
      if (!prediction || prediction.status === 'scored') continue
      Object.assign(prediction, operation.updateOne.update.$set)
      modifiedCount += 1
    }
    return { modifiedCount }
  })

  const identity = {
    matchId: 'demo',
    cycleNumber: 3,
    innings: 1,
    overNumber: 1,
  }
  const firstResult = await predictionService.scoreCompletedOver(identity)
  const secondResult = await predictionService.scoreCompletedOver(identity)

  assert.equal(firstResult.actualRuns, 4)
  assert.equal(firstResult.scored, 3)
  assert.equal(secondResult.scored, 0)
  assert.equal(aggregateCalls, 2)
  assert.deepEqual(predictions.map(({ points }) => points), [10, 3, 0])
  assert.ok(predictions.every(({ status, actualRuns }) => status === 'scored' && actualRuns === 4))
})

test('does not score predictions before six legal deliveries complete the over', async (context) => {
  let predictionReads = 0
  stub(context, Ball, 'aggregate', async () => [{ actualRuns: 9, legalBalls: 5 }])
  stub(context, Prediction, 'find', () => {
    predictionReads += 1
    return predictionQuery([{ _id: 'pending', predictedBucket: '6-10' }])
  })

  const result = await predictionService.scoreCompletedOver({
    matchId: 'demo',
    cycleNumber: 1,
    innings: 1,
    overNumber: 1,
  })

  assert.deepEqual(result, { scored: 0, actualRuns: 9 })
  assert.equal(predictionReads, 0)
})

test('scores predictions automatically when the final legal delivery is processed', async (context) => {
  const predictions = [
    { _id: 'exact', predictedBucket: '0-5', status: 'locked' },
    { _id: 'adjacent', predictedBucket: '6-10', status: 'locked' },
    { _id: 'incorrect', predictedBucket: '11+', status: 'locked' },
  ]
  let resolveScoring
  const scoringCompleted = new Promise((resolve) => {
    resolveScoring = resolve
  })
  stub(context, Ball, 'aggregate', async () => [{ actualRuns: 4, legalBalls: 6 }])
  stub(context, Prediction, 'find', () => predictionQuery(predictions))
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    for (const operation of operations) {
      const prediction = predictions.find(({ _id }) => _id === operation.updateOne.filter._id)
      Object.assign(prediction, operation.updateOne.update.$set)
    }
    resolveScoring()
    return { modifiedCount: operations.length }
  })

  predictionService.schedulePredictionProcessing({
    matchId: 'demo',
    cycleNumber: 4,
    innings: 2,
    overNumber: 3,
    legalBallNumber: 6,
    ballNumber: 6,
    deliveryType: 'normal',
  })
  let timeout
  await Promise.race([
    scoringCompleted,
    new Promise((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Scheduled prediction scoring timed out.')), 1000)
    }),
  ])
  clearTimeout(timeout)

  assert.deepEqual(predictions.map(({ points }) => points), [10, 3, 0])
  assert.ok(predictions.every(({ status, actualRuns }) => status === 'scored' && actualRuns === 4))
})

test('startup recovery scores completed pending predictions and leaves incomplete overs untouched', async (context) => {
  const predictions = [
    { _id: 'complete', matchId: 'demo', cycleNumber: 2, innings: 1, overNumber: 1, predictedBucket: '0-5', status: 'pending' },
    { _id: 'incomplete', matchId: 'demo', cycleNumber: 2, innings: 1, overNumber: 2, predictedBucket: '6-10', points: 0, actualRuns: null, status: 'locked' },
  ]
  stub(context, Prediction, 'aggregate', async () => [
    { _id: { matchId: 'demo', cycleNumber: 2, innings: 1, overNumber: 1 } },
    { _id: { matchId: 'demo', cycleNumber: 2, innings: 1, overNumber: 2 } },
  ])
  stub(context, Ball, 'aggregate', async ([matchStage]) => (
    matchStage.$match.overNumber === 1
      ? [{ actualRuns: 4, legalBalls: 6 }]
      : [{ actualRuns: 7, legalBalls: 5 }]
  ))
  stub(context, Prediction, 'find', (filter) => predictionQuery(
    predictions.filter((prediction) => (
      prediction.matchId === filter.matchId &&
      prediction.cycleNumber === filter.cycleNumber &&
      prediction.innings === filter.innings &&
      prediction.overNumber === filter.overNumber &&
      ['pending', 'locked'].includes(prediction.status)
    ))
  ))
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    for (const operation of operations) {
      const prediction = predictions.find(({ _id }) => _id === operation.updateOne.filter._id)
      Object.assign(prediction, operation.updateOne.update.$set)
    }
    return { modifiedCount: operations.length }
  })
  stub(context, Match, 'findOne', () => matchQuery(exampleMatch()))

  const recovery = await predictionService.recoverCompletedPredictions()

  assert.deepEqual(recovery, { checked: 2, scored: 1, unavailable: 0 })
  assert.deepEqual(
    predictions.map(({ status, points, actualRuns }) => ({ status, points, actualRuns })),
    [
      { status: 'scored', points: 10, actualRuns: 4 },
      { status: 'locked', points: 0, actualRuns: null },
    ]
  )
})

test('scores the same over number independently across innings and match cycles', async (context) => {
  const identities = [
    { matchId: 'demo', cycleNumber: 1, innings: 1, overNumber: 1 },
    { matchId: 'demo', cycleNumber: 1, innings: 2, overNumber: 1 },
    { matchId: 'demo', cycleNumber: 2, innings: 1, overNumber: 1 },
  ]
  const predictions = identities.map((identity, index) => ({
    _id: `prediction-${index}`,
    ...identity,
    predictedBucket: ['0-5', '6-10', '11+'][index],
    status: 'pending',
  }))
  const runsByIdentity = new Map([
    ['1:1', 4],
    ['1:2', 8],
    ['2:1', 12],
  ])
  stub(context, Prediction, 'aggregate', async () => identities.map((_identity, index) => ({
    _id: identities[index],
  })))
  stub(context, Ball, 'aggregate', async ([matchStage]) => {
    const identity = matchStage.$match
    const actualRuns = runsByIdentity.get(`${identity.cycleNumber}:${identity.innings}`)
    return [{ actualRuns, legalBalls: 6 }]
  })
  stub(context, Prediction, 'find', (filter) => predictionQuery(
    predictions.filter((prediction) => (
      prediction.cycleNumber === filter.cycleNumber &&
      prediction.innings === filter.innings &&
      prediction.overNumber === filter.overNumber &&
      prediction.status !== 'scored'
    ))
  ))
  stub(context, Prediction, 'bulkWrite', async (operations) => {
    for (const operation of operations) {
      const prediction = predictions.find(({ _id }) => _id === operation.updateOne.filter._id)
      Object.assign(prediction, operation.updateOne.update.$set)
    }
    return { modifiedCount: operations.length }
  })

  const result = await predictionService.recoverCompletedPredictions()

  assert.deepEqual(result, { checked: 3, scored: 3, unavailable: 0 })
  assert.deepEqual(predictions.map(({ actualRuns, points }) => ({ actualRuns, points })), [
    { actualRuns: 4, points: 10 },
    { actualRuns: 8, points: 10 },
    { actualRuns: 12, points: 10 },
  ])
})

test('first delivery locks predictions for its cycle and over', async (context) => {
  let update
  stub(context, Prediction, 'updateMany', async (filter, updateData) => {
    update = { filter, updateData }
    return { modifiedCount: 1 }
  })

  await predictionService.processBallForPredictions({
    matchId: 'demo',
    cycleNumber: 3,
    innings: 2,
    overNumber: 1,
    ballNumber: 1,
    deliveryType: 'wide',
  })

  assert.deepEqual(update.filter, {
    matchId: 'demo',
    cycleNumber: 3,
    innings: 2,
    overNumber: 1,
    status: 'pending',
  })
  assert.deepEqual(update.updateData, { $set: { status: 'locked' } })
})

test('innings completion finalizes partial and unstarted predictions without scoring them', async (context) => {
  const predictions = [
    { _id: 'partial', matchId: 'demo', cycleNumber: 3, innings: 1, overNumber: 2, predictedBucket: '6-10', status: 'locked', points: 0 },
    { _id: 'unstarted', matchId: 'demo', cycleNumber: 3, innings: 1, overNumber: 3, predictedBucket: '0-5', status: 'pending', points: 0 },
  ]
  stubPredictionStore(context, predictions, [
    { _id: { innings: 1, overNumber: 2 }, actualRuns: 7, legalBalls: 5 },
  ])

  const result = await predictionService.processBallForPredictions(
    {
      matchId: 'demo',
      cycleNumber: 3,
      innings: 1,
      overNumber: 2,
      ballNumber: 5,
      legalBallNumber: 5,
      deliveryType: 'normal',
    },
    { inningsEnded: true }
  )

  assert.deepEqual(result, { scored: 0, actualRuns: null, unavailable: 2 })
  assert.deepEqual(
    predictions.map(({ status, points, actualRuns, resultReason }) => ({
      status,
      points,
      actualRuns,
      resultReason,
    })),
    [
      { status: 'unavailable', points: 0, actualRuns: 7, resultReason: 'innings-ended' },
      { status: 'unavailable', points: 0, actualRuns: null, resultReason: 'innings-ended' },
    ]
  )

  const repeated = await predictionService.finalizeUnfinishedPredictions(
    { matchId: 'demo', cycleNumber: 3, innings: 1 },
    'innings-ended'
  )
  assert.deepEqual(repeated, { scored: 0, unavailable: 0 })
})

test('match completion scores completed overs and voids only unfinished overs', async (context) => {
  const predictions = [
    { _id: 'complete', matchId: 'demo', cycleNumber: 4, innings: 1, overNumber: 1, predictedBucket: '6-10', status: 'pending', points: 0 },
    { _id: 'partial', matchId: 'demo', cycleNumber: 4, innings: 2, overNumber: 1, predictedBucket: '0-5', status: 'locked', points: 0 },
  ]
  stubPredictionStore(context, predictions, [
    { _id: { innings: 1, overNumber: 1 }, actualRuns: 8, legalBalls: 6 },
    { _id: { innings: 2, overNumber: 1 }, actualRuns: 3, legalBalls: 4 },
  ])

  const result = await predictionService.processBallForPredictions(
    {
      matchId: 'demo',
      cycleNumber: 4,
      innings: 2,
      overNumber: 1,
      ballNumber: 4,
      legalBallNumber: 4,
      deliveryType: 'normal',
    },
    { inningsEnded: true, matchEnded: true }
  )

  assert.deepEqual(result, { scored: 1, actualRuns: null, unavailable: 1 })
  assert.deepEqual(
    predictions.map(({ status, points, actualRuns, resultReason }) => ({
      status,
      points,
      actualRuns,
      resultReason,
    })),
    [
      { status: 'scored', points: 10, actualRuns: 8, resultReason: undefined },
      { status: 'unavailable', points: 0, actualRuns: 3, resultReason: 'match-ended' },
    ]
  )
})

test('startup recovery finalizes predictions for an innings closed before restart', async (context) => {
  const predictions = [
    { _id: 'partial', matchId: 'demo', cycleNumber: 5, innings: 1, overNumber: 2, predictedBucket: '11+', status: 'pending', points: 0 },
  ]
  stub(context, Prediction, 'aggregate', async () => [{
    _id: { matchId: 'demo', cycleNumber: 5, innings: 1, overNumber: 2 },
  }])
  stub(context, Match, 'findOne', () => matchQuery({
    cycleNumber: 5,
    status: 'live',
    currentInnings: 2,
    inningsScores: [{ innings: 1, runs: 54, wickets: 10 }],
  }))
  stubPredictionStore(context, predictions, [
    { _id: { innings: 1, overNumber: 2 }, actualRuns: 5, legalBalls: 3 },
  ])

  const recovery = await predictionService.recoverCompletedPredictions()

  assert.deepEqual(recovery, { checked: 1, scored: 0, unavailable: 1 })
  assert.equal(predictions[0].status, 'unavailable')
  assert.equal(predictions[0].actualRuns, 5)
  assert.equal(predictions[0].resultReason, 'innings-ended')
})

test('startup recovery ignores innings summaries preserved from a previous demo cycle', async (context) => {
  const predictions = [
    { _id: 'current-cycle', matchId: 'demo', cycleNumber: 5, innings: 1, overNumber: 1, predictedBucket: '0-5', status: 'pending', points: 0 },
  ]
  stub(context, Prediction, 'aggregate', async () => [{
    _id: { matchId: 'demo', cycleNumber: 5, innings: 1, overNumber: 1 },
  }])
  stub(context, Match, 'findOne', () => matchQuery({
    cycleNumber: 5,
    status: 'live',
    currentInnings: 1,
    inningsScores: [{ innings: 1, runs: 112, wickets: 5 }],
  }))
  stubPredictionStore(context, predictions, [
    { _id: { innings: 1, overNumber: 1 }, actualRuns: 2, legalBalls: 1 },
  ])

  const recovery = await predictionService.recoverCompletedPredictions()

  assert.deepEqual(recovery, { checked: 1, scored: 0, unavailable: 0 })
  assert.equal(predictions[0].status, 'pending')
})

test('leaderboard breaks equal-point ties by correct predictions', async (context) => {
  const firstUser = new mongoose.Types.ObjectId()
  const tiedUser = new mongoose.Types.ObjectId()
  const thirdUser = new mongoose.Types.ObjectId()
  stub(context, Match, 'exists', async () => ({ _id: 'match-id' }))
  stub(context, Prediction, 'aggregate', async () => [
    { userId: firstUser, username: 'First', totalPoints: 20, correctPredictions: 2, totalPredictions: 4 },
    { userId: tiedUser, username: 'Tied', totalPoints: 20, correctPredictions: 1, totalPredictions: 5 },
    { userId: thirdUser, username: 'Third', totalPoints: 10, correctPredictions: 1, totalPredictions: 2 },
  ])

  const leaderboard = await predictionService.getMatchLeaderboard('demo')
  assert.deepEqual(leaderboard.map(({ rank }) => rank), [1, 2, 3])
  assert.equal(leaderboard[0].username, 'First')
  assert.equal(leaderboard[2].userId, thirdUser.toString())
})

test('prediction API rejects unauthenticated requests', async (context) => {
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const response = await new Promise((resolve, reject) => {
    const request = http.get({
      hostname: '127.0.0.1',
      port: server.address().port,
      path: '/api/predictions/demo',
    }, resolve)
    request.on('error', reject)
  })
  response.resume()
  assert.equal(response.statusCode, 401)
})
