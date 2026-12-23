const express = require('express')
const {
  listMatches,
  getMatch,
  getMatchBalls,
  getMatchCommentary,
  createMatchBall,
} = require('../controllers/matchController')
const { protect } = require('../middleware/authMiddleware')
const { requireAdmin } = require('../middleware/adminMiddleware')

const router = express.Router()

router.get('/', listMatches)
router.get('/:id/commentary', getMatchCommentary)
router.get('/:id', getMatch)
router.get('/:id/balls', getMatchBalls)
router.post('/:id/balls', protect, requireAdmin, createMatchBall) 

module.exports = router
