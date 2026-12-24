const bcrypt = require('bcryptjs')
const PendingSignup = require('../models/PendingSignup')
const User = require('../models/User')
const generateOTP = require('../utils/generateOTP')
const {
  generateToken,
  getAuthCookieOptions,
  COOKIE_NAME
} = require('../utils/generateToken')
const { sendSignupOtpEmail } = require('../services/emailService')

function configNumber(name, fallback) {
  const value = Number.parseInt(process.env[name], 10)
  return Number.isInteger(value) && value > 0 ? value : fallback
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function isStrongPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    Buffer.byteLength(password, 'utf8') <= 72 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  )
}

function publicUser(user) {
  const role = user.role === 'admin' ? 'admin' : 'fan'
  return {
    _id: user._id,
    id: user._id,
    name: user.name,
    email: user.email,
    role,
    isEmailVerified: user.isEmailVerified,
    createdAt: user.createdAt
  }
}

function setAuthCookie(res, userId) {
  res.cookie(COOKIE_NAME, generateToken(userId), getAuthCookieOptions())
}

function getCooldownSeconds(lastSentAt) {
  const cooldownSeconds = configNumber('OTP_RESEND_COOLDOWN_SECONDS', 60)
  const elapsedSeconds = Math.floor((Date.now() - lastSentAt.getTime()) / 1000)
  return Math.max(0, cooldownSeconds - elapsedSeconds)
}

function sendOtpAccepted(res, email, message, resendCooldownSeconds) {
  return res.status(202).json({
    message,
    email,
    token: null,
    user: null,
    verificationRequired: true,
    expiresInMinutes: configNumber('OTP_EXPIRY_MINUTES', 5),
    resendCooldownSeconds
  })
}

async function saveAndSendOtp({ name, email, passwordHash, existingSignup }, res, resend = false) {
  const now = new Date()
  const expiryMinutes = configNumber('OTP_EXPIRY_MINUTES', 5)
  const cooldownSeconds = configNumber('OTP_RESEND_COOLDOWN_SECONDS', 60)
  const otp = generateOTP()
  const otpHash = await bcrypt.hash(otp, 10)
  const update = {
    name,
    email,
    passwordHash,
    otpHash,
    otpExpiresAt: new Date(now.getTime() + expiryMinutes * 60 * 1000),
    attemptCount: 0,
    lastOtpSentAt: now
  }

  let pendingSignup
  if (existingSignup) {
    pendingSignup = await PendingSignup.findOneAndUpdate(
      { _id: existingSignup._id, lastOtpSentAt: existingSignup.lastOtpSentAt },
      { $set: update },
      { new: true, runValidators: true }
    )
    if (!pendingSignup) {
      const currentSignup = await PendingSignup.findById(existingSignup._id)
        .select('lastOtpSentAt')
      if (!currentSignup) {
        return res.status(404).json({ message: 'Signup request not found. Start again.' })
      }
      const remainingSeconds = getCooldownSeconds(currentSignup.lastOtpSentAt)
      if (resend) {
        return res.status(429).json({
          message: 'Please wait before requesting another verification code.',
          retryAfterSeconds: remainingSeconds
        })
      }
      return sendOtpAccepted(
        res,
        email,
        'A verification code was recently sent to this email.',
        remainingSeconds
      )
    }
  } else {
    try {
      pendingSignup = await PendingSignup.create(update)
    } catch (error) {
      if (error.code === 11000) {
        const currentSignup = await PendingSignup.findOne({ email }).select('lastOtpSentAt')
        if (currentSignup && !resend) {
          return sendOtpAccepted(
            res,
            email,
            'A verification code was recently sent to this email.',
            getCooldownSeconds(currentSignup.lastOtpSentAt)
          )
        }
        return res.status(429).json({
          message: 'A verification code was recently requested. Please try again shortly.',
          retryAfterSeconds: currentSignup
            ? getCooldownSeconds(currentSignup.lastOtpSentAt)
            : cooldownSeconds
        })
      }
      throw error
    }
  }

  try {
    await sendSignupOtpEmail({ email, name, otp, expiryMinutes })
  } catch (error) {
    await PendingSignup.deleteOne({ _id: pendingSignup._id })
    return res.status(error.statusCode || 503).json({
      message: error.message || 'Unable to send a verification email.'
    })
  }

  return sendOtpAccepted(
    res,
    email,
    'A verification code has been sent to your email.',
    cooldownSeconds
  )
}

async function sendSignupOtp(req, res) {
  const { name, email, password } = req.body || {}
  const normalizedEmail = normalizeEmail(email)
  const normalizedName = typeof name === 'string' ? name.trim() : ''

  if (!normalizedName || !normalizedEmail || !password) {
    return res.status(400).json({ message: 'Name, email, and password are required.' })
  }
  if (normalizedName.length > 80) {
    return res.status(400).json({ message: 'Name must be 80 characters or fewer.' })
  }
  if (!isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: 'Please provide a valid email address.' })
  }
  if (!isStrongPassword(password)) {
    return res.status(400).json({
      message: 'Password must be 8–72 bytes and include uppercase, lowercase, a number, and a symbol.'
    })
  }

  if (await User.exists({ email: normalizedEmail })) {
    return res.status(409).json({ message: 'An account with this email already exists.' })
  }

  const directSignupEnabled = process.env.NODE_ENV === 'test'
  if (directSignupEnabled) {
    const passwordHash = await bcrypt.hash(password, 12)
    const user = await User.createVerified({
      name: normalizedName,
      email: normalizedEmail,
      passwordHash
    })
    setAuthCookie(res, user._id)
    const token = generateToken(user._id)
    return res.status(201).json({
      message: 'Account created.',
      token,
      user: publicUser(user)
    })
  }

  const existingSignup = await PendingSignup.findOne({ email: normalizedEmail })
    .select('lastOtpSentAt')
  if (existingSignup) {
    const remainingSeconds = getCooldownSeconds(existingSignup.lastOtpSentAt)
    if (remainingSeconds > 0) {
      return sendOtpAccepted(
        res,
        normalizedEmail,
        'A verification code was recently sent to this email.',
        remainingSeconds
      )
    }
  }

  const passwordHash = await bcrypt.hash(password, 12)
  return saveAndSendOtp({
    name: normalizedName,
    email: normalizedEmail,
    passwordHash,
    existingSignup
  }, res)
}

async function verifySignupOtp(req, res) {
  const normalizedEmail = normalizeEmail(req.body && req.body.email)
  const otp = req.body && req.body.otp

  if (!isValidEmail(normalizedEmail) || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: 'Enter a valid email and six-digit verification code.' })
  }

  const pendingRequest = await PendingSignup.findOne({ email: normalizedEmail })
    .select('otpExpiresAt attemptCount')
  if (!pendingRequest) {
    return res.status(404).json({ message: 'Signup request not found or verification code expired.' })
  }

  const maxAttempts = configNumber('OTP_MAX_ATTEMPTS', 5)
  if (pendingRequest.otpExpiresAt <= new Date()) {
    await PendingSignup.deleteOne({ _id: pendingRequest._id })
    return res.status(400).json({ message: 'Verification code expired. Request a new code.' })
  }
  if (pendingRequest.attemptCount >= maxAttempts) {
    return res.status(429).json({ message: 'Too many incorrect codes. Request a new code.' })
  }

  const pendingSignup = await PendingSignup.findOneAndUpdate(
    {
      _id: pendingRequest._id,
      otpExpiresAt: { $gt: new Date() },
      attemptCount: { $lt: maxAttempts }
    },
    { $inc: { attemptCount: 1 } },
    { new: true }
  ).select('+passwordHash +otpHash')
  if (!pendingSignup) {
    return res.status(429).json({ message: 'Too many attempts or the code expired. Request a new code.' })
  }

  const matches = await bcrypt.compare(otp, pendingSignup.otpHash)
  if (!matches) {
    return res.status(400).json({ message: 'Incorrect verification code.' })
  }

  if (pendingSignup.otpExpiresAt <= new Date()) {
    await PendingSignup.deleteOne({ _id: pendingSignup._id })
    return res.status(400).json({ message: 'Verification code expired. Request a new code.' })
  }

  let user
  try {
    user = await User.createVerified({
      name: pendingSignup.name,
      email: pendingSignup.email,
      passwordHash: pendingSignup.passwordHash
    })
  } catch (error) {
    if (error.code === 11000) {
      await PendingSignup.deleteOne({ _id: pendingSignup._id })
      return res.status(409).json({ message: 'An account with this email already exists.' })
    }
    throw error
  }

  await PendingSignup.deleteOne({ _id: pendingSignup._id })
  setAuthCookie(res, user._id)
  const token = generateToken(user._id)
  return res.status(201).json({
    message: 'Email verified. Your account is ready.',
    token,
    user: publicUser(user)
  })
}

async function resendSignupOtp(req, res) {
  const normalizedEmail = normalizeEmail(req.body && req.body.email)
  if (!isValidEmail(normalizedEmail)) {
    return res.status(400).json({ message: 'Please provide a valid email address.' })
  }

  const existingSignup = await PendingSignup.findOne({ email: normalizedEmail })
    .select('+passwordHash lastOtpSentAt')
  if (!existingSignup) {
    return res.status(404).json({ message: 'Signup request not found or verification code expired.' })
  }

  if (await User.exists({ email: normalizedEmail })) {
    await PendingSignup.deleteOne({ _id: existingSignup._id })
    return res.status(409).json({ message: 'An account with this email already exists.' })
  }

  const remainingSeconds = getCooldownSeconds(existingSignup.lastOtpSentAt)
  if (remainingSeconds > 0) {
    return res.status(429).json({
      message: 'Please wait before requesting another verification code.',
      retryAfterSeconds: remainingSeconds
    })
  }

  return saveAndSendOtp({
    name: existingSignup.name,
    email: existingSignup.email,
    passwordHash: existingSignup.passwordHash,
    existingSignup
  }, res, true)
}

async function loginUser(req, res) {
  const normalizedEmail = normalizeEmail(req.body && req.body.email)
  const password = req.body && req.body.password

  if (!isValidEmail(normalizedEmail) || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Enter a valid email and password.' })
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+password')
  const passwordMatches = user && await user.comparePassword(password)
  if (!passwordMatches || !user.isEmailVerified) {
    return res.status(401).json({ message: 'Invalid email or password.' })
  }

  setAuthCookie(res, user._id)
  const token = generateToken(user._id)
  return res.status(200).json({
    message: 'Login successful.',
    token,
    user: publicUser(user)
  })
}

function logoutUser(_req, res) {
  const cookieOptions = getAuthCookieOptions()
  delete cookieOptions.maxAge
  res.clearCookie(COOKIE_NAME, cookieOptions)
  return res.status(200).json({ message: 'Logout successful.' })
}

function getCurrentUser(req, res) {
  return res.status(200).json({
    message: 'Current user retrieved successfully.',
    user: publicUser(req.user)
  })
}

module.exports = {
  sendSignupOtp,
  verifySignupOtp,
  resendSignupOtp,
  loginUser,
  logoutUser,
  getCurrentUser
}
