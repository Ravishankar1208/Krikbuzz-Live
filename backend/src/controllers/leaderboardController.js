const {
  getMatchLeaderboard: getLeaderboard,
} = require('../services/predictionService')
const { handleServiceError } = require('./predictionController')

async function getMatchLeaderboard(req, res, next) {
  try {
    const leaderboard = await getLeaderboard(req.params.matchId)
    return res.status(200).json({ success: true, leaderboard })
  } catch (error) {
    return handleServiceError(error, res, next)
  }
}

module.exports = { getMatchLeaderboard }
