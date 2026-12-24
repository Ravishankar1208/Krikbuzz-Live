const express = require('express')
const { getOverallLeaderboard } = require('../controllers/leaderboardController')
const { protect } = require('../middleware/authMiddleware')

const router = express.Router()

router.get('/overall', protect, getOverallLeaderboard)

module.exports = router
