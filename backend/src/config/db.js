const mongoose = require('mongoose')
const User = require('../models/User')
const PendingSignup = require('../models/PendingSignup')
const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Prediction = require('../models/Prediction')
const ChatMessage = require('../models/Message')

let connectionPromise

async function connectDB() {
  const mongoUri = process.env.MONGO_URI
  if (!mongoUri) {
    throw new Error('MONGO_URI is required to connect to MongoDB')
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection
  }

  if (!connectionPromise) {
    connectionPromise = (async () => {
      try {
        await mongoose.connect(mongoUri)
      } catch (_error) {
        throw new Error('MongoDB connection failed. Check MONGO_URI and database network access.')
      }

      try {
        await Promise.all([
          User.init(),
          PendingSignup.init(),
          Match.init(),
          Ball.init(),
          Commentary.init(),
          Prediction.init(),
          ChatMessage.init(),
        ])
      } catch (_error) {
        throw new Error('MongoDB indexes could not be initialized. Check existing account data.')
      }
    })().catch((error) => {
      connectionPromise = null
      throw error
    })
  }

  await connectionPromise
  console.log('MongoDB connected')
  return mongoose.connection
}

module.exports = connectDB
