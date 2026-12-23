const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const { publishBall } = require('../sockets/matchSocket')
const { applyDelivery, getDeliveryPosition } = require('../services/scoreService')
const { scheduleCommentaryGeneration } = require('../services/commentaryService')
const { schedulePredictionProcessing } = require('../services/predictionService')

const ballInputFields = [
  'seq',
  'overIndex',
  'legalBallNumber',
  'innings',
  'overNumber',
  'ballNumber',
  'batter',
  'bowler',
  'batterRuns',
  'extras',
  'totalRuns',
  'wicket',
  'deliveryType',
]

async function listMatches(_req, res, next) {
  try {
    const matches = await Match.find()
      .select('matchId teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings currentBatsman nonStriker currentBowler lastBallSeq inningsScores -_id')
      .lean()

    return res.status(200).json({
      success: true,
      matches: matches.map((match) => ({
        matchId: match.matchId || null,
        teams: match.teams || [],
        status: match.status || 'upcoming',
        currentInnings: match.currentInnings ?? null,
        currentScore: match.currentScore ?? 0,
        legalBalls: match.legalBalls ?? 0,
        wickets: match.wickets ?? 0,
        overs: match.overs ?? 0,
        currentRunRate: match.currentRunRate ?? 0,
        currentTarget: match.currentTarget ?? null,
        oversPerInnings: match.oversPerInnings ?? 20,
        currentBatsman: match.currentBatsman ?? null,
        nonStriker: match.nonStriker ?? null,
        currentBowler: match.currentBowler ?? null,
        lastBallSeq: match.lastBallSeq ?? 0,
        inningsScores: match.inningsScores || [],
      })),
    })
  } catch (error) {
    return next(error)
  }
}

async function getMatch(req, res, next) {
  try {
    const match = await Match.findOne({ matchId: req.params.id })
      .select('matchId teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings currentBatsman nonStriker currentBowler lastBallSeq inningsScores -_id')
      .lean()

    if (!match) {
      return res.status(404).json({ success: false, message: 'Match not found.' })
    }

    return res.status(200).json({ success: true, match })
  } catch (error) {
    return next(error)
  }
}

async function getMatchBalls(req, res, next) {
  const sinceParam = req.query.since
  let since = 0

  if (sinceParam !== undefined) {
    if (typeof sinceParam !== 'string' || !/^\d+$/.test(sinceParam)) {
      return res.status(400).json({ message: 'since must be a non-negative integer.' })
    }

    since = Number(sinceParam)
    if (!Number.isSafeInteger(since)) {
      return res.status(400).json({ message: 'since must be a non-negative integer.' })
    }
  }

  try {
    const balls = await Ball.find({
      matchId: req.params.id,
      seq: { $gt: since },
    })
      .sort({ seq: 1 })
      .lean()

    return res.status(200).json({ success: true, balls })
  } catch (error) {
    return next(error)
  }
}

async function getMatchCommentary(req, res, next) {
  try {
    const commentary = await Commentary.find({ matchId: req.params.id })
      .select('matchId seq innings overNumber ballNumber status text source updatedAt -_id')
      .sort({ seq: 1 })
      .lean()

    return res.status(200).json({ success: true, commentary })
  } catch (error) {
    return next(error)
  }
}

async function createMatchBall(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ message: 'A ball object is required.' })
  }

  try {
    const match = await Match.findOne({ matchId: req.params.id })

    if (!match) {
      return res.status(404).json({ message: 'Match not found.' })
    }
    if (match.status !== 'live') {
      return res.status(409).json({ message: 'Balls can only be added to a live match.' })
    }

    const ballData = {}
    for (const field of ballInputFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        ballData[field] = req.body[field]
      }
    }

    if (ballData.innings !== match.currentInnings) {
      return res.status(409).json({ message: 'Ball innings does not match the current innings.' })
    }

    const scoreResult = applyDelivery(match, ballData)
    if (Number(ballData.totalRuns) !== scoreResult.ball.totalRuns) {
      return res.status(400).json({ message: 'totalRuns does not match batter runs and extras.' })
    }
    if (
      ballData.extras &&
      ballData.extras.total != null &&
      Number(ballData.extras.total) !== scoreResult.ball.extras.total
    ) {
      return res.status(400).json({ message: 'extras.total does not match the extras breakdown.' })
    }

    const position = getDeliveryPosition(match.legalBalls || 0)
    const ball = new Ball({
      ...ballData,
      match: match._id,
      matchId: req.params.id,
      cycleNumber: match.cycleNumber || 1,
      innings: match.currentInnings,
      ...position,
      batter: ballData.batter || match.currentBatsman,
      bowler: ballData.bowler || match.currentBowler,
      ...scoreResult.ball,
    })
    await ball.validate()

    const latestBall = await Ball.findOne({ matchId: req.params.id })
      .sort({ seq: -1 })
      .select('seq')
      .lean()
    const latestSeq = Math.max(match.lastBallSeq || 0, latestBall ? latestBall.seq : 0)
    if (ball.seq <= latestSeq) {
      return res.status(409).json({
        message: 'A new ball must have a sequence number greater than the previous ball.',
      })
    }

    const savedBall = await ball.save()
    const updatedMatch = await Match.findOneAndUpdate(
      { matchId: req.params.id },
      {
        $set: scoreResult.match,
        $max: { lastBallSeq: savedBall.seq },
      },
      { runValidators: true, returnDocument: 'after' }
    )
    if (!updatedMatch) {
      return next(new Error('Match score could not be updated after ball persistence.'))
    }
    publishBall(savedBall, updatedMatch)
    scheduleCommentaryGeneration(savedBall)
    schedulePredictionProcessing(savedBall)

    return res.status(201).json({ success: true, ball: savedBall })
  } catch (error) {
    if (
      error.name === 'ValidationError' ||
      error.name === 'CastError' ||
      error.name === 'TypeError'
    ) {
      const errors = error.errors
        ? Object.values(error.errors).map(({ path, message }) => ({
            field: path,
            message,
          }))
        : [{ field: error.path, message: error.message }]

      return res.status(400).json({ message: 'Invalid ball data.', errors })
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: 'A ball with this sequence number already exists for this match.',
      })
    }

    return next(error)
  }
}

module.exports = {
  listMatches,
  getMatch,
  getMatchBalls,
  getMatchCommentary,
  createMatchBall,
}
