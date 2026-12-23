// Starts the HTTP server for the Express application.
const path = require('node:path')
const http = require('node:http')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })

const app = require('./app')
const connectDB = require('./config/db')
const configureWebSocketServer = require('./config/socket')
const { startDemoSimulator } = require('./services/demoSimulator')
const { recoverCompletedPredictions } = require('./services/predictionService')
const { verifyEmailConfiguration } = require('./services/emailService')

const port = process.env.PORT || 5000
const server = http.createServer(app)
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

async function startServer() {
  validateStartupConfig()
  await connectDB()
  const predictionRecovery = await recoverCompletedPredictions()
  if (predictionRecovery.scored > 0) {
    console.log(`[Predictions] recovered ${predictionRecovery.scored} completed predictions`)
  }
  await startDemoSimulator()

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

  server.listen(port, () => {
    console.log(`Krikbuzz Live API listening on port ${port}`)
  })
}

startServer().catch((error) => {
  console.error(`Unable to start server: ${error.message}`)
  process.exitCode = 1
})
