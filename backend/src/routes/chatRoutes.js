const express = require('express')
const { rateLimit } = require('express-rate-limit')
const {
  createChatMessage,
  getMessages,
  removeChatMessage,
} = require('../controllers/chatController')
const { protect } = require('../middleware/authMiddleware')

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

router.get('/:matchId/messages', protect, getMessages)
router.post('/:matchId/messages', protect, messageLimiter, createChatMessage)
router.delete('/messages/:messageId', protect, removeChatMessage)

module.exports = router
