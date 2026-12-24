const {
  submitPrediction,
  listUserPredictions,
} = require('../services/predictionService')

function handleServiceError(error, res, next) {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    })
  }
  return next(error)
}

async function createPrediction(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ success: false, message: 'A prediction object is required.' })
  }

  try {
    const prediction = await submitPrediction({
      userId: req.user._id,
      matchId: req.body.matchId || req.params.id,
      innings: req.body.innings,
      overNumber: req.body.overNumber ?? req.body.over,
      predictedBucket: req.body.predictedBucket ?? req.body.bucket,
    })
    return res.status(201).json({ success: true, prediction })
  } catch (error) {
    return handleServiceError(error, res, next)
  }
}

async function getUserPredictions(req, res, next) {
  try {
    const predictions = await listUserPredictions({
      userId: req.user._id,
      matchId: req.params.matchId,
    })
    return res.status(200).json({ success: true, predictions })
  } catch (error) {
    return handleServiceError(error, res, next)
  }
}

module.exports = {
  createPrediction,
  getUserPredictions,
  handleServiceError,
}
