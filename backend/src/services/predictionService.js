const Ball = require('../models/Ball')
const Match = require('../models/Match')
const Prediction = require('../models/Prediction')
const User = require('../models/User')
const { publishLeaderboardUpdate } = require('../sockets/matchSocket')

const BUCKETS = ['0-5', '6-10', '11+']
const BUCKET_INDEX = new Map(BUCKETS.map((bucket, index) => [bucket, index]))

class PredictionError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.name = 'PredictionError'
    this.statusCode = statusCode
  }
}

function validateMatchId(matchId) {
  if (typeof matchId !== 'string' || matchId.trim().length === 0) {
    throw new PredictionError(400, 'matchId is required.')
  }
  return matchId.trim()
}

function validatePredictionInput({ innings, overNumber, predictedBucket }) {
  if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
    throw new PredictionError(400, 'innings must be 1 or 2.')
  }
  if (!Number.isInteger(overNumber) || overNumber < 1) {
    throw new PredictionError(400, 'overNumber must be a positive integer.')
  }
  if (!BUCKET_INDEX.has(predictedBucket)) {
    throw new PredictionError(400, 'predictedBucket must be 0-5, 6-10, or 11+.')
  }
}

function getPoints(predictedBucket, actualRuns) {
  const actualBucketIndex = actualRuns <= 5 ? 0 : actualRuns <= 10 ? 1 : 2
  const distance = Math.abs(BUCKET_INDEX.get(predictedBucket) - actualBucketIndex)
  return distance === 0 ? 10 : distance === 1 ? 3 : 0
}

async function submitPrediction({ userId, matchId, innings, overNumber, predictedBucket }) {
  const normalizedMatchId = validateMatchId(matchId)
  validatePredictionInput({ innings, overNumber, predictedBucket })
  if (!userId) {
    throw new PredictionError(401, 'Authentication is required.')
  }

  const match = await Match.findOne({ matchId: normalizedMatchId })
    .select('status currentInnings oversPerInnings cycleNumber cycleStartSeq lastBallSeq currentScore legalBalls')
    .lean()

  if (!match) {
    throw new PredictionError(404, 'Match not found.')
  }
  if (!['live', 'upcoming'].includes(match.status)) {
    throw new PredictionError(409, 'Predictions are closed for this match.')
  }
  if (overNumber > (match.oversPerInnings || 20)) {
    throw new PredictionError(400, 'overNumber exceeds the innings length.')
  }
  if (
    match.status === 'live' &&
    Number.isInteger(match.currentInnings) &&
    innings < match.currentInnings
  ) {
    throw new PredictionError(409, 'Predictions are closed for this innings.')
  }

  const cycleStartSeq = match.cycleStartSeq || 1
  const cycleNumber = match.cycleNumber || 1
  const overHasStarted = () => Ball.exists({
    matchId: normalizedMatchId,
    cycleNumber,
    innings,
    overNumber,
    seq: { $gte: cycleStartSeq },
  })

  if (await overHasStarted()) {
    throw new PredictionError(409, 'Predictions are locked after the over starts.')
  }

  const predictionData = {
    userId,
    matchId: normalizedMatchId,
    cycleNumber,
    innings,
    overNumber,
    predictedBucket,
    points: 0,
    status: 'pending',
    actualRuns: null,
  }

  let prediction
  try {
    prediction = await Prediction.create(predictionData)
  } catch (error) {
    if (error.code === 11000) {
      throw new PredictionError(409, 'A prediction already exists for this over.')
    }
    throw error
  }

  if (await overHasStarted()) {
    await Prediction.deleteOne({ _id: prediction._id })
    throw new PredictionError(409, 'Predictions are locked after the over starts.')
  }

  return prediction
}

async function listUserPredictions({ userId, matchId }) {
  const normalizedMatchId = validateMatchId(matchId)
  if (!userId) {
    throw new PredictionError(401, 'Authentication is required.')
  }
  if (!await Match.exists({ matchId: normalizedMatchId })) {
    throw new PredictionError(404, 'Match not found.')
  }

  return Prediction.find({ userId, matchId: normalizedMatchId })
    .sort({ cycleNumber: 1, innings: 1, overNumber: 1 })
    .lean()
}

function buildLeaderboardPipeline(matchId) {
  const filter = { status: 'scored' }
  if (matchId) filter.matchId = matchId

  return [
    { $match: filter },
    {
      $group: {
        _id: '$userId',
        totalPoints: { $sum: { $ifNull: ['$points', 0] } },
        correctPredictions: {
          $sum: {
            $cond: [{ $eq: ['$points', 10] }, 1, 0],
          },
        },
        totalPredictions: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        let: { userId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$_id', '$$userId'] } } },
          { $project: { _id: 0, name: 1 } },
        ],
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $addFields: {
        accuracyPercentage: {
          $round: [
            {
              $multiply: [
                { $divide: ['$correctPredictions', '$totalPredictions'] },
                100,
              ],
            },
            1,
          ],
        },
      },
    },
    {
      $sort: {
        totalPoints: -1,
        correctPredictions: -1,
        accuracyPercentage: -1,
        _id: 1,
      },
    },
    {
      $project: {
        _id: 0,
        userId: '$_id',
        username: '$user.name',
        totalPoints: 1,
        correctPredictions: 1,
        totalPredictions: 1,
        accuracyPercentage: 1,
      },
    },
  ]
}

async function buildLeaderboard(matchId) {
  const rows = await Prediction.aggregate(buildLeaderboardPipeline(matchId))
  return rows.map((row, index) => ({
    ...row,
    userId: row.userId.toString(),
    rank: index + 1,
  }))
}

async function getOverallLeaderboard() {
  return buildLeaderboard()
}

async function getMatchLeaderboard(matchId) {
  const normalizedMatchId = validateMatchId(matchId)
  if (!await Match.exists({ matchId: normalizedMatchId })) {
    throw new PredictionError(404, 'Match not found.')
  }
  return buildLeaderboard(normalizedMatchId)
}

async function getOverStats({ matchId, cycleNumber, innings, overNumber }) {
  const [over] = await Ball.aggregate([
    {
      $match: {
        matchId,
        cycleNumber,
        innings,
        overNumber,
      },
    },
    {
      $group: {
        _id: null,
        actualRuns: { $sum: '$totalRuns' },
        legalBalls: {
          $sum: {
            $cond: [{ $in: ['$deliveryType', ['wide', 'no-ball']] }, 0, 1],
          },
        },
      },
    },
  ])
  return over || null
}

async function scoreCompletedOver(identity, knownOver = undefined) {
  const { matchId, cycleNumber, innings, overNumber } = identity
  const over = knownOver === undefined ? await getOverStats(identity) : knownOver

  if (!over || over.legalBalls < 6) {
    return { scored: 0, actualRuns: over ? over.actualRuns : null }
  }

  const predictions = await Prediction.find({
    matchId,
    cycleNumber,
    innings,
    overNumber,
    status: { $in: ['pending', 'locked'] },
  }).select('_id predictedBucket').lean()

  if (predictions.length === 0) {
    return { scored: 0, actualRuns: over.actualRuns }
  }

  const result = await Prediction.bulkWrite(
    predictions.map((prediction) => ({
      updateOne: {
        filter: { _id: prediction._id, status: { $in: ['pending', 'locked'] } },
        update: {
          $set: {
            status: 'scored',
            actualRuns: over.actualRuns,
            points: getPoints(prediction.predictedBucket, over.actualRuns),
          },
        },
      },
    })),
    { ordered: false }
  )

  const scored = result.modifiedCount || 0
  if (scored > 0) {
    publishLeaderboardUpdate({ matchId, cycleNumber, innings, overNumber })
  }

  return { scored, actualRuns: over.actualRuns }
}

async function finalizeUnfinishedPredictions(identity, resultReason) {
  const filter = {
    matchId: identity.matchId,
    cycleNumber: identity.cycleNumber,
    status: { $in: ['pending', 'locked'] },
  }
  if (Number.isInteger(identity.innings)) filter.innings = identity.innings

  const predictions = await Prediction.find(filter)
    .select('_id innings overNumber')
    .lean()
  if (predictions.length === 0) return { scored: 0, unavailable: 0 }

  const ballFilter = {
    matchId: identity.matchId,
    cycleNumber: identity.cycleNumber,
  }
  if (Number.isInteger(identity.innings)) ballFilter.innings = identity.innings
  const overStats = await Ball.aggregate([
    { $match: ballFilter },
    {
      $group: {
        _id: { innings: '$innings', overNumber: '$overNumber' },
        actualRuns: { $sum: '$totalRuns' },
        legalBalls: {
          $sum: {
            $cond: [{ $in: ['$deliveryType', ['wide', 'no-ball']] }, 0, 1],
          },
        },
      },
    },
  ])
  const statsByOver = new Map(overStats.map((over) => [
    `${over._id.innings}:${over._id.overNumber}`,
    over,
  ]))

  const completedOvers = new Map()
  for (const prediction of predictions) {
    const key = `${prediction.innings}:${prediction.overNumber}`
    const stats = statsByOver.get(key)
    if (stats?.legalBalls >= 6) {
      completedOvers.set(key, {
        innings: prediction.innings,
        overNumber: prediction.overNumber,
      })
    }
  }

  let scored = 0
  for (const over of completedOvers.values()) {
    const stats = statsByOver.get(`${over.innings}:${over.overNumber}`)
    const result = await scoreCompletedOver(
      { ...identity, ...over },
      stats
    )
    scored += result.scored
  }

  const result = await Prediction.bulkWrite(
    predictions.map((prediction) => ({
      updateOne: {
        filter: { _id: prediction._id, status: { $in: ['pending', 'locked'] } },
        update: {
          $set: {
            status: 'unavailable',
            points: 0,
            actualRuns: statsByOver.get(`${prediction.innings}:${prediction.overNumber}`)?.actualRuns ?? null,
            resultReason,
          },
        },
      },
    })),
    { ordered: false }
  )

  return { scored, unavailable: result.modifiedCount || 0 }
}

async function getMatchLifecycle(identity) {
  const match = await Match.findOne({ matchId: identity.matchId })
    .select('cycleNumber currentInnings status inningsScores')
    .lean()
  if (!match) return { inningsEnded: false, matchEnded: false }

  const matchEnded = match.status === 'completed' ||
    (match.cycleNumber || 1) > identity.cycleNumber
  const inningsEnded = matchEnded ||
    (match.cycleNumber || 1) === identity.cycleNumber && (
      (match.currentInnings || 1) > identity.innings
    )
  return { inningsEnded, matchEnded }
}

async function recoverCompletedPredictions() {
  const pendingOvers = await Prediction.aggregate([
    { $match: { status: { $in: ['pending', 'locked'] } } },
    {
      $group: {
        _id: {
          matchId: '$matchId',
          cycleNumber: '$cycleNumber',
          innings: '$innings',
          overNumber: '$overNumber',
        },
      },
    },
  ])

  let scored = 0
  let unavailable = 0
  const finalizedClosures = new Set()
  for (const { _id: identity } of pendingOvers) {
    const over = await getOverStats(identity)
    if (over && over.legalBalls >= 6) {
      const result = await scoreCompletedOver(identity, over)
      scored += result.scored
      continue
    }

    const lifecycle = await getMatchLifecycle(identity)
    if (!lifecycle.inningsEnded) continue
    const closure = lifecycle.matchEnded
      ? `${identity.matchId}:${identity.cycleNumber}:match`
      : `${identity.matchId}:${identity.cycleNumber}:${identity.innings}`
    if (finalizedClosures.has(closure)) continue
    finalizedClosures.add(closure)
    const result = await finalizeUnfinishedPredictions(
      lifecycle.matchEnded
        ? { matchId: identity.matchId, cycleNumber: identity.cycleNumber }
        : identity,
      lifecycle.matchEnded ? 'match-ended' : 'innings-ended'
    )
    scored += result.scored
    unavailable += result.unavailable
  }

  return { checked: pendingOvers.length, scored, unavailable }
}

async function processBallForPredictions(ball, lifecycle = {}) {
  const identity = {
    matchId: ball.matchId,
    cycleNumber: ball.cycleNumber || 1,
    innings: ball.innings,
    overNumber: ball.overNumber,
  }

  if (ball.ballNumber === 1) {
    await Prediction.updateMany(
      { ...identity, status: 'pending' },
      { $set: { status: 'locked' } }
    )
  }

  const legalBallNumber = ball.legalBallNumber == null ? ball.ballNumber : ball.legalBallNumber
  let result = { scored: 0, actualRuns: null }
  if (legalBallNumber === 6 && !['wide', 'no-ball'].includes(ball.deliveryType)) {
    result = await scoreCompletedOver(identity)
  }
  if (lifecycle.inningsEnded) {
    const finalized = await finalizeUnfinishedPredictions(
      lifecycle.matchEnded
        ? { matchId: identity.matchId, cycleNumber: identity.cycleNumber }
        : identity,
      lifecycle.matchEnded ? 'match-ended' : 'innings-ended'
    )
    result.scored += finalized.scored
    result.unavailable = finalized.unavailable
  }
  return result
}

function schedulePredictionProcessing(ball, lifecycle) {
  setImmediate(() => {
    processBallForPredictions(ball, lifecycle).catch((error) => {
      console.error(`[Predictions] ball processing failed: ${error.name || 'Error'}`)
    })
  })
}

module.exports = {
  BUCKETS,
  PredictionError,
  getPoints,
  submitPrediction,
  listUserPredictions,
  getOverallLeaderboard,
  getMatchLeaderboard,
  scoreCompletedOver,
  finalizeUnfinishedPredictions,
  recoverCompletedPredictions,
  processBallForPredictions,
  schedulePredictionProcessing,
}
