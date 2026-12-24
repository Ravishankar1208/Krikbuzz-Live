const path = require('node:path')
const http = require('node:http')
const readline = require('node:readline')
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') })

const connectDB = require('../config/db')
const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Prediction = require('../models/Prediction')
const ChatMessage = require('../models/Message')
const mongoose = require('mongoose')
const { ensureDemoMatch } = require('../services/demoSimulator')

async function confirmReset() {
  const argument = process.argv.find((value) => value.startsWith('--confirm='))
  const confirmedArgument = argument
    ? argument.slice('--confirm='.length)
    : process.env.npm_config_confirm
  if (confirmedArgument === 'RESET_MATCH_DATA') {
    return true
  }

  if (!process.stdin.isTTY) return false

  const prompt = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  const answer = await new Promise((resolve) => {
    prompt.question('Type RESET MATCH DATA to delete old match records: ', resolve)
  })
  prompt.close()
  return answer.trim() === 'RESET MATCH DATA'
}

function serverIsRunning() {
  const port = Number(process.env.PORT || 5000)
  return new Promise((resolve) => {
    const request = http.get(
      { hostname: '127.0.0.1', port, path: '/api/health', timeout: 750 },
      (response) => {
        response.resume()
        resolve(true)
      }
    )
    request.on('timeout', () => {
      request.destroy()
      resolve(false)
    })
    request.on('error', () => resolve(false))
  })
}

async function run() {
  if (!await confirmReset()) {
    console.error('Reset cancelled. Use --confirm=RESET_MATCH_DATA for explicit confirmation.')
    process.exitCode = 1
    return
  }

  if (await serverIsRunning()) {
    console.error('Reset cancelled: stop the backend server before resetting match data.')
    process.exitCode = 1
    return
  }

  await connectDB()

  const collections = [
    ['matches', Match],
    ['balls', Ball],
    ['commentary', Commentary],
    ['predictions', Prediction],
    ['chat messages', ChatMessage],
  ]
  const deleted = {}

  try {
    for (const [label, model] of collections) {
      const result = await model.deleteMany({})
      deleted[label] = result.deletedCount || 0
      console.log(`${label}: ${deleted[label]} deleted`)
    }

    const freshMatch = await ensureDemoMatch()
    console.log(`fresh demo match: ${freshMatch.matchId}`)
  } catch (error) {
    console.error(`Reset failed: ${error.name || 'Error'}: ${error.message}`)
    process.exitCode = 1
  } finally {
    await mongoose.connection.close()
  }
}

run().catch((error) => {
  console.error(`Reset could not complete: ${error.name || 'Error'}`)
  process.exitCode = 1
})
