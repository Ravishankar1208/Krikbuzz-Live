const express = require('express')
const { rateLimit } = require('express-rate-limit')
const {
  sendSignupOtp,
  verifySignupOtp,
  resendSignupOtp,
  loginUser,
  logoutUser,
  getCurrentUser
} = require('../controllers/authController')
const { protect } = require('../middleware/authMiddleware')

const router = express.Router()
const fifteenMinutes = 15 * 60 * 1000

function createLimiter(limit, message) {
  return rateLimit({
    windowMs: fifteenMinutes,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message }
  })
}

router.post(
  '/signup',
  createLimiter(5, 'Too many verification requests. Please try again later.'),
  sendSignupOtp
)

router.post(
  '/send-signup-otp',
  createLimiter(5, 'Too many verification requests. Please try again later.'),
  sendSignupOtp
)
router.post(
  '/verify-signup-otp',
  createLimiter(10, 'Too many verification attempts. Please try again later.'),
  verifySignupOtp
)
router.post(
  '/resend-signup-otp',
  createLimiter(5, 'Too many resend requests. Please try again later.'),
  resendSignupOtp
)
router.post(
  '/login',
  createLimiter(10, 'Too many login attempts. Please try again later.'),
  loginUser
)
router.post('/logout', logoutUser)
router.get('/me', protect, getCurrentUser)

module.exports = router
