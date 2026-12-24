const mongoose = require('mongoose')
const User = require('../models/User')
const PendingSignup = require('../models/PendingSignup')
const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Prediction = require('../models/Prediction')
const ChatMessage = require('../models/Message')

let connectionPromise

async function initializeModelIndexes() {
  const models = [
    User,
    PendingSignup,
    Match,
    Ball,
    Commentary,
    Prediction,
    ChatMessage,
  ]

  for (const Model of models) {
    try {
      await Model.init()
      console.log(`[MongoDB] indexes ready: ${Model.collection.name}`)
    } catch (originalError) {
      const error = new Error(`Index initialization failed for ${Model.collection.name}`)
      error.name = 'IndexInitializationError'
      error.code = originalError.code
      error.codeName = originalError.codeName
      error.modelName = Model.modelName
      error.collectionName = Model.collection.name
      error.originalError = originalError
      throw error
    }
  }
}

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

      await initializeModelIndexes()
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
