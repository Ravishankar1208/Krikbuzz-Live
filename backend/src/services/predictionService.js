const Ball = require('../models/Ball')
const Match = require('../models/Match')
const Prediction = require('../models/Prediction')
const User = require('../models/User')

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
  const overHasStarted = () => Ball.exists({
    matchId: normalizedMatchId,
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
    cycleNumber: match.cycleNumber || 1,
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

async function getMatchLeaderboard(matchId) {
  const normalizedMatchId = validateMatchId(matchId)
  if (!await Match.exists({ matchId: normalizedMatchId })) {
    throw new PredictionError(404, 'Match not found.')
  }

  const rows = await Prediction.aggregate([
    { $match: { matchId: normalizedMatchId } },
    {
      $group: {
        _id: '$userId',
        totalPoints: { $sum: '$points' },
        correctPredictions: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$status', 'scored'] }, { $eq: ['$points', 10] }] },
              1,
              0,
            ],
          },
        },
        totalPredictions: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $project: {
        _id: 0,
        userId: '$_id',
        username: '$user.name',
        totalPoints: 1,
        correctPredictions: 1,
        totalPredictions: 1,
      },
    },
    { $sort: { totalPoints: -1, correctPredictions: -1, userId: 1 } },
  ])

  let previousPoints = null
  let currentRank = 0
  return rows.map((row, index) => {
    if (index === 0 || row.totalPoints !== previousPoints) {
      currentRank = index + 1
    }
    previousPoints = row.totalPoints
    return {
      ...row,
      userId: row.userId.toString(),
      rank: currentRank,
    }
  })
}

async function scoreCompletedOver({ matchId, cycleNumber, innings, overNumber }) {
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

  return { scored: result.modifiedCount || 0, actualRuns: over.actualRuns }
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
  for (const { _id: identity } of pendingOvers) {
    const result = await scoreCompletedOver(identity)
    scored += result.scored
  }

  return { checked: pendingOvers.length, scored }
}

async function processBallForPredictions(ball) {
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
  if (legalBallNumber === 6 && !['wide', 'no-ball'].includes(ball.deliveryType)) {
    return scoreCompletedOver(identity)
  }
  return { scored: 0, actualRuns: null }
}

function schedulePredictionProcessing(ball) {
  setImmediate(() => {
    processBallForPredictions(ball).catch((error) => {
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
  getMatchLeaderboard,
  scoreCompletedOver,
  recoverCompletedPredictions,
  processBallForPredictions,
  schedulePredictionProcessing,
}
