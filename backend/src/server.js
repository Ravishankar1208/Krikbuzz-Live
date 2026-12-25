// Starts the HTTP server for the Express application.
const path = require('node:path')
const http = require('node:http')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })

const app = require('./app')
const connectDB = require('./config/db')
const configureWebSocketServer = require('./config/socket')
const { startDemoSimulator, stopDemoSimulator } = require('./services/demoSimulator')
const { startSportmonksSync, stopSportmonksSync } = require('./services/sportmonksSyncService')
const { recoverCompletedPredictions } = require('./services/predictionService')
const { verifyEmailConfiguration } = require('./services/emailService')
const { getServerListenErrorMessage } = require('./utils/serverListenError')
const { closeRedis } = require('./services/redisPubSubService')

const port = process.env.PORT || 5000
const server = http.createServer(app)
let serverStarted = false
configureWebSocketServer(server)

function logSmtpVerificationFailure(error) {
  const diagnostics = error.smtpDiagnostics || {}
  const safeDetails = {
    code: typeof diagnostics.code === 'string' ? diagnostics.code : 'unknown',
    command: typeof diagnostics.command === 'string' ? diagnostics.command : 'unknown',
    responseCode: Number.isInteger(diagnostics.responseCode)
      ? diagnostics.responseCode
      : null,
    response: typeof diagnostics.response === 'string'
      ? diagnostics.response
      : 'No SMTP response message provided'
  }

  console.error(`[SMTP] verification failed: ${JSON.stringify(safeDetails)}`)
}

function validateStartupConfig() {
  const requiredVariables = ['MONGO_URI', 'JWT_SECRET', 'COOKIE_SECRET', 'CLIENT_URL']
  const missingVariables = requiredVariables.filter((name) => !process.env[name])

  if (missingVariables.length) {
    throw new Error(`Missing required environment variables: ${missingVariables.join(', ')}`)
  }

  if (process.env.JWT_SECRET.length < 32 || process.env.COOKIE_SECRET.length < 32) {
    throw new Error('JWT_SECRET and COOKIE_SECRET must each be at least 32 characters')
  }
}

function getIndexName(message) {
  const explicitName = message.match(/name:\s*"([^"]+)"/i)
  if (explicitName) return explicitName[1]

  const duplicateIndex = message.match(/index:\s*([^\s,]+)\s+dup key/i)
  return duplicateIndex ? duplicateIndex[1] : null
}

function logStartupFailure(error) {
  if (error.name === 'IndexInitializationError') {
    const mongoError = error.originalError || error
    const originalMessage = String(mongoError.message || error.message)
    const safeMessage = originalMessage.replace(
      /dup key:\s*\{[^}]*\}/gi,
      'dup key: { <redacted> }'
    )
    const diagnostics = {
      model: error.modelName || null,
      collection: error.collectionName || null,
      code: mongoError.code || error.code || null,
      codeName: mongoError.codeName || error.codeName || null,
      indexName: mongoError.indexName || getIndexName(originalMessage),
      keyFields: mongoError.keyPattern ? Object.keys(mongoError.keyPattern) : null,
      message: safeMessage,
    }

    console.error(`[MongoDB] index initialization failed: ${JSON.stringify(diagnostics)}`)
    console.error('Unable to start server: MongoDB indexes could not be initialized.')
    return
  }

  console.error(`Unable to start server: ${error.message}`)
}

async function startServer() {
  if (serverStarted) return
  serverStarted = true
  validateStartupConfig()
  await connectDB()
  const predictionRecovery = await recoverCompletedPredictions()
  if (predictionRecovery.scored > 0) {
    console.log(`[Predictions] recovered ${predictionRecovery.scored} completed predictions`)
  }
  if (predictionRecovery.unavailable > 0) {
    console.log(`[Predictions] finalized ${predictionRecovery.unavailable} unavailable predictions`)
  }
  server.once('error', (error) => {
    console.error(getServerListenErrorMessage(error))
    process.exitCode = 1
    if (error.code === 'EADDRINUSE') {
      process.exit(1)
    }
  })
  server.listen(port, async () => {
    console.log(`Krikbuzz Live API listening on port ${port}`)

    const matchDataMode = String(process.env.MATCH_DATA_MODE || 'demo').trim().toLowerCase()
    if (matchDataMode === 'real') {
      if (!process.env.SPORTMONKS_API_TOKEN) {
        console.error('MATCH_DATA_MODE=real requires SPORTMONKS_API_TOKEN')
      } else {
        try {
          await startSportmonksSync()
        } catch (error) {
          console.error(
            `[Sportmonks] initial sync unavailable: ${error.message || 'Provider unavailable'}`
          )
        }
      }
      await startDemoSimulator()
    } else if (matchDataMode === 'demo') {
      await startDemoSimulator()
    } else {
      console.error('MATCH_DATA_MODE must be either "demo" or "real"')
    }

    if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
      try {
        await verifyEmailConfiguration()
        console.log('Gmail SMTP configuration verified')
      } catch (error) {
        logSmtpVerificationFailure(error)
      }
    } else {
      console.warn('Gmail SMTP is not configured; email OTP signup is unavailable')
    }
  })
}

startServer().catch((error) => {
  logStartupFailure(error)
  process.exitCode = 1
})

let shutdownStarted = false
async function shutdown(signal) {
  if (shutdownStarted) return
  shutdownStarted = true
  console.log(`[Server] received ${signal}; shutting down`)
  await stopSportmonksSync()
  await stopDemoSimulator()
  await closeRedis()
  server.close(() => {
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 5000).unref()
}

process.once('SIGTERM', () => void shutdown('SIGTERM'))
process.once('SIGINT', () => void shutdown('SIGINT'))
