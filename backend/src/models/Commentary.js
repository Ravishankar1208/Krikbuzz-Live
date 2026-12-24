const mongoose = require('mongoose')

const commentarySchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Sequence number must be an integer.',
      },
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
    overNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    ballNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
    },
    status: {
      type: String,
      enum: ['pending', 'ready', 'failed'],
      default: 'pending',
      required: true,
    },
    text: {
      type: String,
      trim: true,
      default: null,
    },
    source: {
      type: String,
      enum: ['rule-based', 'ai'],
      default: 'rule-based',
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
      max: 3,
    },
  },
  { timestamps: true }
)

commentarySchema.index({ matchId: 1, seq: 1 }, { unique: true })

module.exports = mongoose.models.Commentary || mongoose.model('Commentary', commentarySchema)
