const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const { publishBall } = require('../sockets/matchSocket')
const { applyDelivery, getDeliveryPosition } = require('../services/scoreService')
const { scheduleCommentaryGeneration } = require('../services/commentaryService')
const { schedulePredictionProcessing } = require('../services/predictionService')

function getCompletedMatchResult(match, inningsScores) {
  const firstInnings = inningsScores.find((innings) => innings.innings === 1)
  const secondInnings = inningsScores.find((innings) => innings.innings === 2)
  if (!firstInnings || !secondInnings) {
    return { result: 'Match completed', winner: null }
  }

  if (secondInnings.runs > firstInnings.runs) {
    const winner = match.teams[1].name
    return { winner, result: `${winner} won by ${10 - secondInnings.wickets} wickets` }
  }
  if (secondInnings.runs < firstInnings.runs) {
    const winner = match.teams[0].name
    return { winner, result: `${winner} won by ${firstInnings.runs - secondInnings.runs} runs` }
  }
  return { winner: null, result: 'Match tied' }
}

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

function getModeFilter() {
  const mode = String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase()
  return mode === 'real'
    ? {
        $or: [
          { provider: 'sportmonks' },
          { matchId: 'demo' },
        ],
      }
    : {
        $or: [
          { provider: null },
          { provider: { $exists: false } },
        ],
      }
}

async function listMatchFilterOptions(_req, res, next) {
  try {
    const filter = getModeFilter()
    const [teams, tournaments, formats] = await Promise.all([
      Match.distinct('teams.name', filter),
      Promise.all([
        Match.distinct('tournament', filter),
        Match.distinct('seriesName', filter),
      ]).then((values) => values.flat()),
      Match.distinct('format', filter),
    ])

    const cleanValues = (values) => (
      [...new Set((Array.isArray(values) ? values : [])
        .filter((value) => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean))]
        .sort((left, right) => left.localeCompare(right))
    )

    return res.status(200).json({
      success: true,
      teams: cleanValues(teams),
      tournaments: cleanValues(tournaments),
      formats: cleanValues(formats),
    })
  } catch (error) {
    return next(error)
  }
}

async function listMatches(_req, res, next) {
  try {
    const limit = Math.min(50, Math.max(1, Number.parseInt(_req.query.limit, 10) || 20))
    const page = Math.max(1, Number.parseInt(_req.query.page, 10) || 1)
    const filter = getModeFilter()
    const isRealMode = String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase() === 'real'
    const status = typeof _req.query.status === 'string'
      ? _req.query.status.trim().toLowerCase()
      : ''
    if (['live', 'upcoming', 'completed', 'postponed', 'cancelled'].includes(status)) {
      filter.status = status
    }
    if (status === 'live' && isRealMode) {
      filter.provider = 'sportmonks'
      delete filter.$or
    }
    if (status === 'upcoming') {
      filter.provider = 'sportmonks'
      delete filter.$or
    }
    if (status === 'completed') {
      filter.provider = 'sportmonks'
      delete filter.$or
      const recentDays = Math.min(
        365,
        Math.max(30, Number.parseInt(process.env.SPORTMONKS_RECENT_DAYS, 10) || 90)
      )
      const cutoff = new Date(Date.now() - recentDays * 24 * 60 * 60 * 1000)
      filter.$and = [
        ...(filter.$and || []),
        { status: 'completed' },
        {
          $or: [
            { completedAt: { $gte: cutoff } },
            { completedAt: null, startingAt: { $gte: cutoff } },
          ],
        },
      ]
    } else if (!status && isRealMode) {
      filter.provider = 'sportmonks'
      delete filter.$or
      const recentDays = Math.min(
        365,
        Math.max(30, Number.parseInt(process.env.SPORTMONKS_RECENT_DAYS, 10) || 90)
      )
      const cutoff = new Date(Date.now() - recentDays * 24 * 60 * 60 * 1000)
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { status: { $ne: 'completed' } },
            { completedAt: { $gte: cutoff } },
            { completedAt: null, startingAt: { $gte: cutoff } },
          ],
        },
      ]
    }

    const team = typeof _req.query.team === 'string' ? _req.query.team.trim() : ''
    const tournament = typeof _req.query.tournament === 'string'
      ? _req.query.tournament.trim()
      : ''
    const format = typeof _req.query.format === 'string'
      ? _req.query.format.trim()
      : ''
    const search = typeof _req.query.search === 'string' ? _req.query.search.trim() : ''

    function escapeRegex(value) {
      return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }

    if (team) {
      const teamRegex = new RegExp(escapeRegex(team), 'i')
      filter['teams.name'] = teamRegex
    }
    if (tournament) {
      const tournamentRegex = new RegExp(escapeRegex(tournament), 'i')
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { tournament: tournamentRegex },
            { seriesName: tournamentRegex },
          ],
        },
      ]
    }
    if (format) {
      const formatRegex = /^t20/i.test(format)
        ? /^T20/i
        : /^odi/i.test(format)
          ? /^ODI/i
          : /^test/i.test(format)
            ? /^Test/i
            : new RegExp(`^${escapeRegex(format)}$`, 'i')
      filter.format = formatRegex
    }
    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), 'i')
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { 'teams.name': searchRegex },
            { 'teams.shortName': searchRegex },
            { tournament: searchRegex },
            { seriesName: searchRegex },
            { format: searchRegex },
            { venue: searchRegex },
            { result: searchRegex },
          ],
        },
      ]
    }

    const date = typeof _req.query.date === 'string' ? _req.query.date.trim() : ''
    const dateFrom = typeof _req.query.dateFrom === 'string'
      ? _req.query.dateFrom.trim()
      : ''
    const dateTo = typeof _req.query.dateTo === 'string'
      ? _req.query.dateTo.trim()
      : ''
    function parseDateBoundary(value, endOfDay) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
      const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+05:30`)
      return Number.isNaN(date.getTime()) ? null : date
    }
    if (date && status !== 'live') {
      const from = parseDateBoundary(date, false)
      const to = parseDateBoundary(date, true)
      if (from && to) {
        filter.$and = [
          ...(filter.$and || []),
          {
            $or: [
              { startingAt: { $gte: from, $lte: to } },
              { completedAt: { $gte: from, $lte: to } },
            ],
          },
        ]
      }
    } else if (status !== 'live' && (dateFrom || dateTo)) {
      const dateFilter = {}
      const from = dateFrom ? parseDateBoundary(dateFrom, false) : null
      const to = dateTo ? parseDateBoundary(dateTo, true) : null
      if (from) dateFilter.$gte = from
      if (to) dateFilter.$lte = to
      if (Object.keys(dateFilter).length > 0) {
        filter.$and = [
          ...(filter.$and || []),
          {
            $or: [
              { startingAt: dateFilter },
              { completedAt: dateFilter },
            ],
          },
        ]
      }
    }

    let sort = { startingAt: 1, _id: 1 }
    if (status === 'live') sort = { startingAt: -1, _id: -1 }
    if (status === 'upcoming') sort = { startingAt: 1, _id: 1 }
    if (status === 'completed') sort = { completedAt: -1, startingAt: -1, _id: -1 }

    let query = Match.find(filter)
      .select('matchId provider providerFixtureId providerName tournament seriesName format startingAt venue teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings battingTeamIndex bowlingTeamIndex currentBatsman nonStriker currentBowler lastBallSeq inningsScores winner result completedAt createdAt updatedAt -_id')
    if (typeof query.sort === 'function') query = query.sort(sort)
    if (typeof query.skip === 'function') query = query.skip((page - 1) * limit)
    if (typeof query.limit === 'function') query = query.limit(limit)
    let matches = await query.lean()

    if (!status && isRealMode) {
      const hasRealLiveMatch = matches.some((match) =>
        match.status === 'live' && match.provider === 'sportmonks'
      )
      if (!hasRealLiveMatch) {
        let demoQuery = Match.find({ matchId: 'demo', status: 'live' })
          .select('matchId provider providerFixtureId providerName tournament seriesName format startingAt venue teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings battingTeamIndex bowlingTeamIndex currentBatsman nonStriker currentBowler lastBallSeq inningsScores winner result completedAt createdAt updatedAt -_id')
        if (typeof demoQuery.limit === 'function') demoQuery = demoQuery.limit(1)
        const demoMatches = await demoQuery.lean()
        matches = [...demoMatches, ...matches]
      }

      const byId = new Map()
      matches.forEach((match) => {
        if (match.matchId && !byId.has(match.matchId)) byId.set(match.matchId, match)
      })
      matches = [...byId.values()].sort((left, right) => {
        if (left.status === 'live' && right.status !== 'live') return -1
        if (right.status === 'live' && left.status !== 'live') return 1
        if (left.status === 'completed' && right.status === 'completed') {
          const leftDate = left.completedAt || left.startingAt
          const rightDate = right.completedAt || right.startingAt
          return new Date(rightDate || 0).getTime() - new Date(leftDate || 0).getTime()
        }
        if (left.status === 'upcoming' && right.status === 'upcoming') {
          return new Date(left.startingAt || 0).getTime() - new Date(right.startingAt || 0).getTime()
        }
        return 0
      }).slice(0, limit)
    }

    if (
      status === 'live' &&
      String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase() === 'real' &&
      matches.length === 0
    ) {
      let demoQuery = Match.find({ matchId: 'demo', status: 'live' })
        .select('matchId provider providerFixtureId providerName tournament seriesName format startingAt venue teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings battingTeamIndex bowlingTeamIndex currentBatsman nonStriker currentBowler lastBallSeq inningsScores winner result completedAt createdAt updatedAt -_id')
      if (typeof demoQuery.sort === 'function') demoQuery = demoQuery.sort({ startingAt: -1, _id: -1 })
      if (typeof demoQuery.limit === 'function') demoQuery = demoQuery.limit(limit)
      matches = await demoQuery.lean()
    }

    return res.status(200).json({
      success: true,
      matches: matches.map((match) => ({
        matchId: match.matchId || null,
        provider: match.provider || null,
        providerFixtureId: match.providerFixtureId ?? null,
        providerName: match.providerName || null,
        tournament: match.tournament || match.seriesName || null,
        seriesName: match.seriesName || null,
        format: match.format || null,
        startingAt: match.startingAt || null,
        venue: match.venue || null,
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
        battingTeamIndex: match.battingTeamIndex ?? null,
        bowlingTeamIndex: match.bowlingTeamIndex ?? null,
        currentBatsman: match.currentBatsman ?? null,
        nonStriker: match.nonStriker ?? null,
        currentBowler: match.currentBowler ?? null,
        lastBallSeq: match.lastBallSeq ?? 0,
        inningsScores: match.inningsScores || [],
        winner: match.winner ?? null,
        result: match.result ?? null,
        completedAt: match.completedAt ?? null,
        date: match.startingAt || null,
      })),
      pagination: {
        page,
        limit,
        hasMore: matches.length === limit,
      },
    })
  } catch (error) {
    return next(error)
  }
}

async function getMatch(req, res, next) {
  try {
    const mode = String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase()
    const filter = mode === 'real'
      ? {
          matchId: req.params.id,
          $or: [
            { provider: 'sportmonks' },
            { matchId: 'demo' },
          ],
        }
      : { matchId: req.params.id }
    const match = await Match.findOne(filter)
      .select('matchId provider providerFixtureId providerName tournament seriesName format startingAt venue teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings battingTeamIndex bowlingTeamIndex currentBatsman nonStriker currentBowler lastBallSeq inningsScores winner result completedAt createdAt updatedAt -_id')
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
    const mode = String(process.env.MATCH_DATA_MODE || 'demo').toLowerCase()
    const filter = mode === 'real'
      ? {
          matchId: req.params.id,
          $or: [
            { provider: 'sportmonks' },
            { matchId: 'demo' },
          ],
        }
      : { matchId: req.params.id }
    const match = await Match.findOne(filter)
      .select('matchId cycleNumber cycleStartSeq status')
      .lean()
    if (!match) {
      return res.status(404).json({ success: false, message: 'Match not found.' })
    }
    const ballFilter = {
      matchId: req.params.id,
      seq: { $gt: since },
    }
    if (req.params.id === 'demo' && match.status === 'live') {
      ballFilter.cycleNumber = match.cycleNumber || 1
    }
    const balls = await Ball.find(ballFilter)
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
    if (match.provider === 'sportmonks') {
      return res.status(409).json({
        message: 'Sportmonks matches cannot be changed by synthetic ball simulation.',
      })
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
    const matchUpdates = { ...scoreResult.match }
    const inningsEnded = (
      scoreResult.match.currentInnings !== match.currentInnings ||
      scoreResult.match.status === 'completed'
    )
    const matchEnded = scoreResult.match.status === 'completed'
    if (matchUpdates.status === 'completed') {
      Object.assign(matchUpdates, getCompletedMatchResult(match, matchUpdates.inningsScores), {
        completedAt: new Date(),
      })
    }

    const updatedMatch = await Match.findOneAndUpdate(
      { matchId: req.params.id },
      {
        $set: matchUpdates,
        $max: { lastBallSeq: savedBall.seq },
      },
      { runValidators: true, returnDocument: 'after' }
    )
    if (!updatedMatch) {
      return next(new Error('Match score could not be updated after ball persistence.'))
    }
    publishBall(savedBall, updatedMatch)
    scheduleCommentaryGeneration(savedBall)
    schedulePredictionProcessing(savedBall, { inningsEnded, matchEnded })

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
  listMatchFilterOptions,
  listMatches,
  getMatch,
  getMatchBalls,
  getMatchCommentary,
  createMatchBall,
}
