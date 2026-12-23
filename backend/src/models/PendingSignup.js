const mongoose = require('mongoose')

const pendingSignupSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    unique: true
  },
  passwordHash: {
    type: String,
    required: true,
    select: false
  },
  otpHash: {
    type: String,
    required: true,
    select: false
  },
  otpExpiresAt: {
    type: Date,
    required: true,
    expires: 0
  },
  attemptCount: {
    type: Number,
    default: 0,
    min: 0
  },
  lastOtpSentAt: {
    type: Date,
    required: true
  }
}, {
  timestamps: true
})

module.exports = mongoose.model('PendingSignup', pendingSignupSchema)
