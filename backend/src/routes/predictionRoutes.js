const express = require('express')
const {
  createPrediction,
  getUserPredictions,
} = require('../controllers/predictionController')
const { getMatchLeaderboard } = require('../controllers/leaderboardController')
const { protect } = require('../middleware/authMiddleware')

const router = express.Router()

router.post('/', protect, createPrediction)
router.get('/:matchId/leaderboard', protect, getMatchLeaderboard)
router.get('/:matchId', protect, getUserPredictions)

module.exports = router
