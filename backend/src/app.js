// Configures the Express application and its health-check endpoint.
const express = require('express')
const cors = require('cors')
const cookieParser = require('cookie-parser')
const helmet = require('helmet')
const authRoutes = require('./routes/authRoutes')
const matchRoutes = require('./routes/matchRoutes')
const predictionRoutes = require('./routes/predictionRoutes')
const leaderboardRoutes = require('./routes/leaderboardRoutes')
const chatRoutes = require('./routes/chatRoutes')
const aiRoutes = require('./routes/aiRoutes')
const errorMiddleware = require('./middleware/errorMiddleware')

const app = express()

app.use(helmet())
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true
}))
app.use(express.json({ limit: '10kb' }))
app.use(cookieParser(process.env.COOKIE_SECRET))

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok' })
})

app.use('/api/auth', authRoutes)
app.use('/api/matches', matchRoutes)
app.use('/api/predictions', predictionRoutes)
app.use('/api/leaderboard', leaderboardRoutes)
app.use('/api/chat', chatRoutes)
app.use('/api', aiRoutes)
app.use(errorMiddleware)

module.exports = app
