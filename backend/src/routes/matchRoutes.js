const express = require('express')
const { rateLimit } = require('express-rate-limit')
const {
  listMatchFilterOptions,
  listMatches,
  getMatch,
  getMatchBalls,
  getMatchCommentary,
  createMatchBall,
} = require('../controllers/matchController')
const { protect } = require('../middleware/authMiddleware')
const { requireAdmin } = require('../middleware/adminMiddleware')
const { createPrediction } = require('../controllers/predictionController')
const { getMatchLeaderboard } = require('../controllers/leaderboardController')
const { createChatMessage } = require('../controllers/chatController')
const { runDemoDelivery } = require('../services/demoSimulator')
const { syncSportmonksMatches } = require('../services/sportmonksSyncService')

const router = express.Router()
const messageLimiter = rateLimit({
  windowMs: 10_000,
  limit: 5,
  keyGenerator: (req) => `user:${req.user._id}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler(_req, res) {
    return res.status(429).json({
      success: false,
      message: 'Chat rate limit exceeded. You can send up to 5 messages every 10 seconds.',
    })
  },
})

router.get('/', listMatches)
router.get('/filter-options', listMatchFilterOptions)
router.get('/:id/commentary', getMatchCommentary)
router.get('/:id', getMatch)
router.get('/:id/balls', getMatchBalls)
router.post('/:id/balls', protect, requireAdmin, createMatchBall)
router.post('/:id/predictions', protect, createPrediction)
router.get('/:id/leaderboard', protect, getMatchLeaderboard)
router.post('/:id/chat', protect, messageLimiter, createChatMessage)
router.post('/:id/simulate', protect, requireAdmin, async (req, res, next) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({ success: false, message: 'Match not found.' })
    }
    await runDemoDelivery(Math.random, req.user.role === 'admin' ? 'admin:' + String(req.user._id) : null)
    return res.status(200).json({ success: true, message: 'Demo delivery simulated.' })
  } catch (error) {
    return next(error)
  }
})
router.post('/sync-real', protect, requireAdmin, async (_req, res, next) => {
  try {
    if (String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase() !== 'real') {
      return res.status(409).json({
        success: false,
        message: 'Real-match sync is unavailable because MATCH_DATA_MODE is not real.',
      })
    }
    const result = await syncSportmonksMatches()
    return res.status(200).json({ success: true, ...result })
  } catch (error) {
    if (error.isSportmonksError) {
      return res.status(error.statusCode || 502).json({
        success: false,
        message: error.message,
      })
    }
    return next(error)
  }
})

module.exports = router
