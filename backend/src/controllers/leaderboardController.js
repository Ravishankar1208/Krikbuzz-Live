const {
  getOverallLeaderboard: getOverall,
  getMatchLeaderboard: getLeaderboard,
} = require('../services/predictionService')
const { handleServiceError } = require('./predictionController')

async function getOverallLeaderboard(_req, res, next) {
  try {
    const leaderboard = await getOverall()
    return res.status(200).json({ success: true, leaderboard })
  } catch (error) {
    return handleServiceError(error, res, next)
  }
}

async function getMatchLeaderboard(req, res, next) {
  try {
    const leaderboard = await getLeaderboard(req.params.matchId)
    return res.status(200).json({ success: true, leaderboard })
  } catch (error) {
    return handleServiceError(error, res, next)
  }
}

module.exports = { getOverallLeaderboard, getMatchLeaderboard }
