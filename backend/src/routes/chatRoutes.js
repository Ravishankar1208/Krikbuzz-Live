const express = require('express')
const {
  createChatMessage,
  getMessages,
  removeChatMessage,
} = require('../controllers/chatController')
const { protect } = require('../middleware/authMiddleware')
const { checkDistributedLimit } = require('../services/redisPubSubService')

const router = express.Router()
const messageLimiter = async (req, res, next) => {
  try {
    const allowed = await checkDistributedLimit({
      key: `chat:${req.user._id}`,
      limit: 5,
      windowMs: 10_000,
    })
    if (allowed) return next()
    res.set('RateLimit-Limit', '5')
    res.set('RateLimit-Remaining', '0')
    res.set('RateLimit-Reset', '10')
    return res.status(429).json({
      success: false,
      message: 'Chat rate limit exceeded. You can send up to 5 messages every 10 seconds.',
    })
  } catch (error) {
    return next(error)
  }
}

router.get('/:matchId/messages', protect, getMessages)
router.post('/:matchId/messages', protect, messageLimiter, createChatMessage)
router.delete('/messages/:messageId', protect, removeChatMessage)

module.exports = router
