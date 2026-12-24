const mongoose = require('mongoose')

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    clientMessageId: {
      type: String,
      required: true,
      maxlength: 128,
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'flagged', 'removed'],
      default: 'approved',
      required: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    moderatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
)

chatMessageSchema.index({
  matchId: 1,
  moderationStatus: 1,
  createdAt: -1,
  _id: -1,
})
chatMessageSchema.index({ matchId: 1, userId: 1, createdAt: -1 })
chatMessageSchema.index(
  { matchId: 1, userId: 1, clientMessageId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientMessageId: { $type: 'string' } },
  }
)
chatMessageSchema.set('toJSON', {
  transform(_document, returnedMessage) {
    delete returnedMessage.__v
    delete returnedMessage.clientMessageId
    return returnedMessage
  },
})

module.exports = mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema)
