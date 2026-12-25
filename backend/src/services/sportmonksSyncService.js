const Match = require('../models/Match')
const Ball = require('../models/Ball')
const { getFixture, getFixtures, getLivescores } = require('./sportmonksService')
const { publishBall, publishMatchUpdate } = require('../sockets/matchSocket')
const { scheduleCommentaryGeneration } = require('./commentaryService')

let syncTimer = null
let discoveryTimer = null
let syncRunning = false
let discoveryRunning = false
let syncStarted = false
let syncCooldownUntil = 0

function toSafeInteger(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : fallback
}

function parseOvers(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

function normalizeStatus(fixture) {
  const status = String(fixture.status || '').trim().toLowerCase()
  if (['postp.', 'postponed'].includes(status) || status === 'postponed') return 'postponed'
  if (['cancelled', 'canceled'].includes(status)) return 'cancelled'
  if (['finished', 'abandoned', 'aban.', 'completed', 'draw', 'no result'].includes(status)) {
    return 'completed'
  }
  if (['scheduled', 'ns', 'not started', 'upcoming'].includes(status)) return 'upcoming'
  if (status.includes('innings') ||
      status.includes('inning') ||
      status === 'live' ||
      status === 'in progress' ||
      status === 'break' ||
      status === 'stumps' ||
      status === 'stump' ||
      status === 'lunch' ||
      status === 'tea' ||
      status === 'rain delay' ||
      status === 'innings break') {
    return 'live'
  }
  if (fixture.live === true) return 'live'
  return 'upcoming'
}

function formatOvers(legalBalls) {
  return Math.floor(legalBalls / 6) + (legalBalls % 6) / 10
}

function oversToLegalBalls(value) {
  if (value == null || value === '') return null
  const text = String(value).trim()
  const match = /^(\d+)(?:\.(\d))?$/.exec(text)
  if (!match) return null
  const completedOvers = Number(match[1])
  const ballDigit = match[2] == null ? 0 : Number(match[2])
  if (!Number.isSafeInteger(completedOvers) || ballDigit < 0 || ballDigit > 5) return null
  return completedOvers * 6 + ballDigit
}

function deriveOversLimit(fixture) {
  const type = String(fixture?.type || fixture?.format || '').trim().toUpperCase()
  if (type.includes('T10')) return 10
  if (type.includes('T20') || type.includes('20')) return 20
  if (type.includes('ODI') || type.includes('ONE DAY')) return 50
  if (type.includes('TEST')) return 90
  return null
}

function parseProviderTimestamp(fixture) {
  if (!fixture || typeof fixture !== 'object') return null
  const fields = [
    'completed_at',
    'completion_at',
    'date_completed',
    'completed',
    'finished_at',
    'ended_at',
    'match_completed_at',
  ]
  for (const field of fields) {
    const value = fixture[field]
    if (typeof value !== 'string' && !(value instanceof Date)) continue
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date
  }
  return null
}

function parseStartingTimestamp(fixture) {
  if (!fixture || typeof fixture !== 'object') return null
  const fields = ['starting_at', 'start_at', 'fixture_start_at', 'match_start_at']
  for (const field of fields) {
    const value = fixture[field]
    if (typeof value !== 'string' && !(value instanceof Date)) continue
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date
  }
  if (typeof fixture.starting_at_date === 'string' && typeof fixture.starting_at_time === 'string') {
    const date = new Date(`${fixture.starting_at_date}T${fixture.starting_at_time}`)
    if (!Number.isNaN(date.getTime())) return date
  }
  return null
}

function hasMatchSyncChanged(existing, update) {
  if (!existing) return true
  const fields = [
    'tournament', 'seriesName', 'format', 'startingAt', 'teams', 'venue',
    'status', 'currentInnings', 'currentScore', 'wickets', 'overs',
    'currentRunRate', 'legalBalls', 'currentTarget', 'oversPerInnings',
    'battingTeamIndex', 'bowlingTeamIndex', 'currentBatsman', 'currentBowler',
    'inningsScores', 'winner', 'result', 'completedAt',
  ]
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(update, field)) continue
    const left = existing[field]
    const right = update[field]
    if (field === 'startingAt' || field === 'completedAt') {
      const leftTime = left ? new Date(left).getTime() : null
      const rightTime = right ? new Date(right).getTime() : null
      if (leftTime !== rightTime) return true
      continue
    }
    if (JSON.stringify(left) !== JSON.stringify(right)) return true
  }
  return false
}

function deriveDiscoveryMetadata(fixture) {
  const round = typeof fixture?.round === 'string' && fixture.round.trim()
    ? fixture.round.trim()
    : null
  const league = fixture?.league?.name || fixture?.league_name || null
  const season = fixture?.season?.name || fixture?.season_name || null
  const stage = fixture?.stage?.name || fixture?.stage_name || null
  const tournament = league || season || stage || round || null
  const seriesName = league || season || stage || round || null
  const format = typeof fixture?.type === 'string' && fixture.type.trim()
    ? fixture.type.trim()
    : null
  return { tournament, seriesName, format, startingAt: parseStartingTimestamp(fixture) }
}

function parseInningsNumber(value) {
  const text = String(value == null ? '' : value).trim().toLowerCase()
  const match = /\b([1-4])(st|nd|rd|th)?\b/.exec(text)
  if (match) return Number(match[1])
  if (text.includes('first')) return 1
  if (text.includes('second')) return 2
  if (text.includes('third')) return 3
  if (text.includes('fourth')) return 4
  return null
}

function deriveCurrentInnings(fixture, inningsScores, providerBalls) {
  const fromStatus = parseInningsNumber(fixture.status)
  if (fromStatus) return fromStatus

  const fromBalls = providerBalls
    .map((ball) => {
      const match = /^S([1-4])$/i.exec(String(ball.scoreboard || ''))
      return match ? Number(match[1]) : null
    })
    .filter(Number.isInteger)
  if (fromBalls.length > 0) return Math.max(...fromBalls)

  if (Array.isArray(fixture.runs) && fixture.runs.length > 0) {
    const runInnings = fixture.runs
      .map((run) => toSafeInteger(run.inning, 0))
      .filter((value) => value >= 1)
    if (runInnings.length > 0) return Math.max(...runInnings)
  }

  if (inningsScores.length > 0) {
    return Math.max(...inningsScores.map((item) => item.innings))
  }
  if (fixture.last_period != null) {
    const fromPeriod = toSafeInteger(fixture.last_period, 0)
    if (fromPeriod >= 1 && fromPeriod <= 4) return fromPeriod
  }
  return 1
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function normalizeTeam(team, fallbackId, fallbackIndex) {
  const name = team?.name || `Team ${fallbackIndex + 1}`
  return {
    name,
    shortName: String(team?.code || initials(name) || `T${fallbackIndex + 1}`).slice(0, 8),
    logo: team?.image_path || null,
    providerTeamId: Number.isFinite(Number(team?.id)) ? Number(team.id) : fallbackId || null,
    players: Array.isArray(team?.lineup)
      ? team.lineup.map((player) => player.fullname || `${player.firstname || ''} ${player.lastname || ''}`.trim()).filter(Boolean)
      : [],
  }
}

function normalizeInnings(fixture, teams, providerBalls = []) {
  const teamIndexByProviderId = new Map(
    teams.map((team, index) => [team.providerTeamId, index])
  )
  const legalBallsByInnings = new Map()
  const extrasByInnings = new Map()
  for (const scoreboard of Array.isArray(fixture.scoreboards) ? fixture.scoreboards : []) {
    const inningMatch = /^S([1-4])$/i.exec(String(scoreboard.scoreboard || ''))
    if (!inningMatch || scoreboard.type !== 'extra') continue
    const inningNumber = Number(inningMatch[1])
    extrasByInnings.set(inningNumber, {
      wides: toSafeInteger(scoreboard.wide),
      noBalls: toSafeInteger(scoreboard.noball_balls),
      byes: toSafeInteger(scoreboard.bye),
      legByes: toSafeInteger(scoreboard.leg_bye),
      penalty: toSafeInteger(scoreboard.penalty),
      total: toSafeInteger(scoreboard.total),
    })
  }
  for (const ball of providerBalls) {
    const normalized = normalizeBall(ball, new Map())
    if (!normalized.innings) continue
    const score = ball.score || {}
    const isWide = normalized.deliveryType === 'wide'
    const isNoBall = normalized.deliveryType === 'no-ball'
    const isLegal = !isWide && !isNoBall && score.ball === true
    if (isLegal) {
      legalBallsByInnings.set(
        normalized.innings,
        (legalBallsByInnings.get(normalized.innings) || 0) + 1
      )
    }
  }

  const innings = new Map()
  for (const run of Array.isArray(fixture.runs) ? fixture.runs : []) {
    const inningNumber = toSafeInteger(run.inning, 0)
    if (inningNumber < 1 || inningNumber > 4) continue
    const teamIndex = teamIndexByProviderId.get(Number(run.team_id))
    const providerLegalBalls = legalBallsByInnings.get(inningNumber)
    const providerOvers = oversToLegalBalls(run.overs)
    const providerBallsAreComplete = providerLegalBalls != null &&
      providerOvers != null &&
      providerLegalBalls === providerOvers
    const legalBalls = providerBallsAreComplete
      ? providerLegalBalls
      : (providerOvers || 0)
    const extras = extrasByInnings.get(inningNumber) || null
    innings.set(inningNumber, {
      innings: inningNumber,
      providerInningsId: `S${inningNumber}`,
      battingTeamIndex: teamIndex == null ? (inningNumber - 1) % 2 : teamIndex,
      runs: toSafeInteger(run.score),
      wickets: Math.min(10, toSafeInteger(run.wickets)),
      legalBalls,
      overs: providerBallsAreComplete
        ? formatOvers(providerLegalBalls)
        : parseOvers(run.overs),
      extras,
      fallOfWickets: [],
    })
  }
  return [...innings.values()].sort((left, right) => left.innings - right.innings)
}

function parseBallPosition(ball) {
  const match = /^(\d+)\.(\d+)$/.exec(String(ball?.ball || ''))
  if (!match) return null
  const overIndex = Number(match[1])
  const ballNumber = Number(match[2])
  if (!Number.isSafeInteger(overIndex) || !Number.isSafeInteger(ballNumber)) return null
  return {
    overIndex,
    legalBallNumber: ballNumber,
    overNumber: overIndex + 1,
    ballNumber,
  }
}

function normalizeBall(ball, inningsByScoreboard) {
  const score = ball?.score || {}
  const scoreName = String(score.name || '').trim()
  const normalizedName = scoreName.toLowerCase()
  const isWide = Boolean(ball?.wide) ||
    normalizedName.includes('wide') ||
    toSafeInteger(score.wide) > 0
  const isNoBall = score.noball === true ||
    toSafeInteger(score.noball_runs) > 0 ||
    normalizedName.includes('no ball')
  const isBye = score.bye === true ||
    toSafeInteger(score.bye) > 0 ||
    /\bbye\b/i.test(scoreName)
  const isLegBye = score.leg_bye === true ||
    toSafeInteger(score.leg_bye) > 0 ||
    /\bleg[\s-]?bye\b/i.test(scoreName)
  const isPenalty = score.penalty === true ||
    toSafeInteger(score.penalty) > 0 ||
    normalizedName.includes('penalty')

  let deliveryType = 'normal'
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0, total: 0 }
  if (isWide) {
    deliveryType = 'wide'
    const countMatch = /(\d+)\s*wide/i.exec(scoreName)
    extras.wides = countMatch ? toSafeInteger(countMatch[1], 1) : toSafeInteger(score.wide, 1)
  } else if (isNoBall) {
    deliveryType = 'no-ball'
    extras.noBalls = 1
  } else if (isBye) {
    deliveryType = 'bye'
    const countMatch = /(\d+)\s*bye/i.exec(scoreName)
    extras.byes = countMatch
      ? toSafeInteger(countMatch[1], 1)
      : (toSafeInteger(score.bye) || toSafeInteger(score.runs) || 1)
  } else if (isLegBye) {
    deliveryType = 'leg-bye'
    const countMatch = /(\d+)\s*leg[\s-]?bye/i.exec(scoreName)
    extras.legByes = countMatch
      ? toSafeInteger(countMatch[1], 1)
      : (toSafeInteger(score.leg_bye) || toSafeInteger(score.runs) || 1)
  } else if (isPenalty) {
    extras.penalty = toSafeInteger(score.penalty) ||
      toSafeInteger(score.runs) ||
      1
  }

  if (isNoBall) {
    const noBallRunMatch = /no ball(?:\s*\+\s*)(\d+)\s*run/i.exec(normalizedName)
    extras.noBalls = 1
  }
  extras.total = extras.wides + extras.noBalls + extras.byes + extras.legByes + extras.penalty

  const scoreRuns = score.runs != null
    ? toSafeInteger(score.runs)
    : toSafeInteger(score.total)
  const batterRuns = isWide || isNoBall || isBye || isLegBye || isPenalty
    ? Math.max(0, scoreRuns - extras.total)
    : scoreRuns

  const position = parseBallPosition(ball)
  const inningsMatch = /^S([1-4])$/i.exec(String(ball?.scoreboard || ''))
  const innings = inningsMatch
    ? Number(inningsMatch[1])
    : (inningsByScoreboard instanceof Map
      ? (inningsByScoreboard.get(String(ball?.scoreboard)) || 1)
      : 1)

  let kind = null
  if (normalizedName.includes('catch')) kind = 'caught'
  else if (normalizedName.includes('lbw')) kind = 'lbw'
  else if (normalizedName.includes('run out')) kind = 'runOut'
  else if (normalizedName.includes('stump')) kind = 'stumped'
  else if (normalizedName.includes('bowled') || normalizedName.includes('clean bowled')) kind = 'bowled'
  else if (normalizedName.includes('obstruct')) kind = 'obstructingField'
  else if (normalizedName.includes('retired out')) kind = 'retiredOut'
  else if (normalizedName.includes('hit twice')) kind = 'hitBallTwice'
  else if (normalizedName.includes('hit wicket')) kind = 'hitWicket'

  const wicket = {
    isWicket: Boolean(score.is_wicket || score.out === true || ball?.batsmanout_id != null),
    kind,
    playerOut: ball?.batsmanout_id != null
      ? (ball?.batsman?.fullname || ball?.batsman?.name || null)
      : null,
  }

  return {
    providerDeliveryId: ball.id != null ? String(ball.id) : null,
    innings,
    providerInningsId: /^S[1-4]$/i.test(String(ball?.scoreboard || ''))
      ? String(ball.scoreboard).toUpperCase()
      : null,
    ...position,
    batter: ball.batsman?.fullname || ball.batsman?.name || null,
    bowler: ball.bowler?.fullname || ball.bowler?.name || null,
    batterRuns,
    extras,
    totalRuns: batterRuns + extras.total,
    wicket,
    deliveryType,
  }
}

async function syncFixture(fixture) {
  const localTeam = fixture.localteam || null
  const visitorTeam = fixture.visitorteam || null
  const teams = [
    normalizeTeam(localTeam, fixture.localteam_id, 0),
    normalizeTeam(visitorTeam, fixture.visitorteam_id, 1),
  ]
  const providerBalls = Array.isArray(fixture.balls) ? [...fixture.balls] : []
  providerBalls.sort((left, right) => {
    const leftInningsMatch = /^S([1-4])$/i.exec(String(left.scoreboard || ''))
    const rightInningsMatch = /^S([1-4])$/i.exec(String(right.scoreboard || ''))
    const leftInnings = leftInningsMatch ? Number(leftInningsMatch[1]) : 1
    const rightInnings = rightInningsMatch ? Number(rightInningsMatch[1]) : 1
    if (leftInnings !== rightInnings) return leftInnings - rightInnings
    const leftPosition = parseBallPosition(left)
    const rightPosition = parseBallPosition(right)
    if (!leftPosition || !rightPosition) return 0
    if (leftPosition.overIndex !== rightPosition.overIndex) return leftPosition.overIndex - rightPosition.overIndex
    return leftPosition.ballNumber - rightPosition.ballNumber
  })

  const inningsScores = normalizeInnings(fixture, teams, providerBalls)
  const status = normalizeStatus(fixture)
  const currentInnings = deriveCurrentInnings(fixture, inningsScores, providerBalls)
  const currentSummary = inningsScores.find((item) => item.innings === currentInnings)
  const firstSummary = inningsScores.find((item) => item.innings === 1)
  const latestCurrentInningsBall = [...providerBalls]
    .reverse()
    .find((ball) => {
      const match = /^S([1-4])$/i.exec(String(ball?.scoreboard || ''))
      return (!match && currentInnings === 1) || (match && Number(match[1]) === currentInnings)
    })
  const latestBatter = latestCurrentInningsBall?.batsman?.fullname ||
    latestCurrentInningsBall?.batsman?.name ||
    null
  const latestBowler = latestCurrentInningsBall?.bowler?.fullname ||
    latestCurrentInningsBall?.bowler?.name ||
    null
  const battingTeamIndex = currentSummary?.battingTeamIndex ?? ((currentInnings - 1) % 2)
  const bowlingTeamIndex = battingTeamIndex === 0 ? 1 : 0
  const oversPerInnings = deriveOversLimit(fixture)
  const completedAt = status === 'completed' ? parseProviderTimestamp(fixture) : null
  const discovery = deriveDiscoveryMetadata(fixture)

  const matchId = `sportmonks-${fixture.id}`
  const initialUpdate = {
        matchId,
        provider: 'sportmonks',
        providerFixtureId: Number(fixture.id),
        providerName: 'Sportmonks',
        tournament: discovery.tournament,
        seriesName: discovery.seriesName,
        format: discovery.format,
        startingAt: discovery.startingAt,
        teams,
        venue: fixture.venue?.name || null,
        status,
        currentInnings,
        currentScore: currentSummary?.runs || 0,
        wickets: currentSummary?.wickets || 0,
        overs: currentSummary?.overs || 0,
        currentRunRate: currentSummary && currentSummary.overs > 0
          ? Number((currentSummary.runs / currentSummary.overs).toFixed(2))
          : 0,
        legalBalls: currentSummary?.legalBalls || 0,
        battingTeamIndex,
        bowlingTeamIndex,
        currentBatsman: latestBatter,
        currentBowler: latestBowler,
        currentTarget: status === 'live' && firstSummary
          ? firstSummary.runs + 1
          : null,
        oversPerInnings,
        inningsScores,
        winner: fixture.winner_team_id
          ? teams.find((team) => team.providerTeamId === Number(fixture.winner_team_id))?.name || null
          : null,
        result: fixture.note || (status === 'completed' ? 'Match completed' : null),
        completedAt,
      }
  const existingMatch = await Match.findOne({ matchId }).lean()
  const matchChanged = hasMatchSyncChanged(existingMatch, initialUpdate)
  const initialMatch = matchChanged
    ? await Match.findOneAndUpdate(
        { matchId },
        { $set: initialUpdate },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
      )
    : existingMatch

  let newBallCount = 0
  let latestSeq = initialMatch.lastBallSeq || 0
  const latestBall = await Ball.findOne({ matchId })
    .sort({ seq: -1 })
    .select('seq')
    .lean()
  latestSeq = Math.max(latestSeq, latestBall?.seq || 0)
  const newlySavedBalls = []

  for (let index = 0; index < providerBalls.length; index += 1) {
    const normalized = normalizeBall(providerBalls[index], new Map())
    if (!normalized.providerDeliveryId || !normalized.overNumber || !normalized.ballNumber) continue

    const existing = await Ball.findOne({
      matchId,
      providerDeliveryId: normalized.providerDeliveryId,
    }).select('_id').lean()
    if (existing) continue

    latestSeq += 1
    const saved = await Ball.findOneAndUpdate(
      { matchId, providerDeliveryId: normalized.providerDeliveryId },
      {
        $set: {
          match: initialMatch._id,
          matchId,
          providerDeliveryId: normalized.providerDeliveryId,
          cycleNumber: 1,
          seq: latestSeq,
          overIndex: normalized.overIndex,
          legalBallNumber: normalized.legalBallNumber,
          innings: normalized.innings,
          providerInningsId: normalized.providerInningsId,
          overNumber: normalized.overNumber,
          ballNumber: normalized.ballNumber,
          batter: normalized.batter,
          bowler: normalized.bowler,
          batterRuns: normalized.batterRuns,
          extras: normalized.extras,
          totalRuns: normalized.totalRuns,
          wicket: normalized.wicket,
          deliveryType: normalized.deliveryType,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
    )
    newBallCount += 1
    newlySavedBalls.push(saved)
  }

  const finalUpdate = {
        status,
        tournament: discovery.tournament,
        seriesName: discovery.seriesName,
        format: discovery.format,
        startingAt: discovery.startingAt,
        currentInnings,
        currentScore: currentSummary?.runs || 0,
        wickets: currentSummary?.wickets || 0,
        overs: currentSummary?.overs || 0,
        legalBalls: currentSummary?.legalBalls || 0,
        battingTeamIndex,
        bowlingTeamIndex,
        currentBatsman: latestBatter,
        currentBowler: latestBowler,
        currentRunRate: currentSummary && currentSummary.overs > 0
          ? Number((currentSummary.runs / currentSummary.overs).toFixed(2))
          : 0,
        currentTarget: status === 'live' && firstSummary
          ? firstSummary.runs + 1
          : null,
        oversPerInnings,
        inningsScores,
        lastBallSeq: latestSeq,
        winner: fixture.winner_team_id
          ? teams.find((team) => team.providerTeamId === Number(fixture.winner_team_id))?.name || null
          : null,
        result: fixture.note || (status === 'completed' ? 'Match completed' : null),
        completedAt,
      }
  const finalMatchChanged = matchChanged ||
    hasMatchSyncChanged(existingMatch, finalUpdate) ||
    latestSeq !== (existingMatch?.lastBallSeq || 0)
  const match = finalMatchChanged
    ? await Match.findOneAndUpdate(
        { matchId },
        { $set: { ...finalUpdate, lastBallSeq: latestSeq } },
        { runValidators: true, returnDocument: 'after' }
      )
    : initialMatch

  for (const saved of newlySavedBalls) {
    publishBall(saved, match)
    scheduleCommentaryGeneration(saved)
  }
  if (finalMatchChanged || newBallCount > 0) publishMatchUpdate(match)
  return { match, newBallCount }
}

async function syncLiveSportmonksMatches() {
  const liveIds = new Set()
  const liveFixturesById = new Map()
  let liveResponse = { data: [] }

  try {
    liveResponse = await getLivescores({ include: true })
  } catch (error) {
    if (error.statusCode === 503) throw error
  }

  for (const fixture of (Array.isArray(liveResponse.data) ? liveResponse.data : [])) {
    if (fixture?.id != null) {
      const fixtureId = String(fixture.id)
      liveIds.add(fixtureId)
      liveFixturesById.set(fixtureId, fixture)
    }
  }

  const knownLiveMatches = await Match.find({
    provider: 'sportmonks',
    status: 'live',
  })
    .select('providerFixtureId')
    .lean()
  for (const match of knownLiveMatches) {
    if (match.providerFixtureId != null) liveIds.add(String(match.providerFixtureId))
  }

  let synced = 0
  let newBalls = 0
  for (const fixtureId of liveIds) {
    try {
      let fixture = liveFixturesById.get(fixtureId)
      try {
        const detailedResponse = await getFixture(fixtureId, { include: true })
        if (detailedResponse?.data) fixture = detailedResponse.data
      } catch (error) {
        if (![502, 504].includes(error.statusCode)) throw error
      }
      if (!fixture) continue
      fixture.live = normalizeStatus(fixture) === 'live'
      const result = await syncFixture(fixture)
      synced += 1
      newBalls += result.newBallCount
    } catch (error) {
      if (error.statusCode === 503) throw error
      if ([502, 504].includes(error.statusCode)) continue
      throw error
    }
  }

  return { synced, newBalls }
}

async function syncSportmonksMatches({ limit = 2000 } = {}) {
  const safeLimit = Math.min(2000, Math.max(20, Number(limit) || 2000))
  const fixturesById = new Map()
  let page = 1

  let fixtureDiscoveryError = null
  try {
    while (fixturesById.size < safeLimit && page <= 20) {
      const fixtureResponse = await getFixtures({ page, limit: 100, include: false })
      const pageFixtures = Array.isArray(fixtureResponse.data) ? fixtureResponse.data : []
      for (const fixture of pageFixtures) {
        if (fixture?.id != null) fixturesById.set(String(fixture.id), fixture)
        if (fixturesById.size >= safeLimit) break
      }
      if (pageFixtures.length === 0) break

      const pagination = fixtureResponse.meta?.pagination || fixtureResponse.pagination || null
      const lastPage = Number(pagination?.last_page ?? pagination?.total_pages ?? 0)
      if (lastPage > 0) {
        if (page >= lastPage) break
      } else {
        if (pageFixtures.length < 100) break
      }
      page += 1
    }
  } catch (error) {
    fixtureDiscoveryError = error
  }

  const discovered = [...fixturesById.values()]
  let liveResponse = { data: [] }
  try {
    liveResponse = await getLivescores({ include: true })
  } catch (error) {
    if (error.statusCode === 503) throw error
    if (![502, 504].includes(error.statusCode)) throw error
  }
  const liveIds = new Set(
    (Array.isArray(liveResponse.data) ? liveResponse.data : [])
      .map((fixture) => Number(fixture.id))
      .filter(Number.isFinite)
  )
  for (const liveFixture of (Array.isArray(liveResponse.data) ? liveResponse.data : [])) {
    if (liveFixture?.id != null) {
      liveFixture.live = true
      fixturesById.set(String(liveFixture.id), liveFixture)
    }
  }
  for (const fixture of discovered) {
    if (liveIds.has(Number(fixture.id))) fixture.live = true
  }

  const combinedFixtures = [...fixturesById.values()]
  const recentDays = Math.min(
    365,
    Math.max(30, Number.parseInt(process.env.SPORTMONKS_RECENT_DAYS, 10) || 90)
  )
  const recentCutoff = Date.now() - recentDays * 24 * 60 * 60 * 1000
  const completedCandidates = combinedFixtures
    .filter((fixture) => {
      if (normalizeStatus(fixture) !== 'completed') return false
      const completedAt = parseProviderTimestamp(fixture)
      const startingAt = parseStartingTimestamp(fixture)
      const recentTimestamp = completedAt || startingAt
      return Boolean(recentTimestamp && recentTimestamp.getTime() >= recentCutoff)
    })
    .sort((left, right) => {
      const leftDate = parseProviderTimestamp(left)?.getTime() ||
        parseStartingTimestamp(left)?.getTime() || 0
      const rightDate = parseProviderTimestamp(right)?.getTime() ||
        parseStartingTimestamp(right)?.getTime() || 0
      return rightDate - leftDate
    })
    .slice(0, 20)

  const liveCandidates = combinedFixtures.filter(
    (fixture) => normalizeStatus(fixture) === 'live'
  )
  const upcomingCandidates = combinedFixtures
    .filter((fixture) => {
      const status = normalizeStatus(fixture)
      if (status !== 'upcoming') return false
      const startingAt = parseStartingTimestamp(fixture)
      if (!startingAt || Number.isNaN(startingAt.getTime())) return false
      const explicitScheduledStatus = /^(ns|scheduled|not started|upcoming)$/i.test(
        String(fixture.status || '').trim()
      )
      return explicitScheduledStatus || startingAt.getTime() >= Date.now()
    })
    .sort((left, right) => {
      const leftDate = parseStartingTimestamp(left)?.getTime() || Number.MAX_SAFE_INTEGER
      const rightDate = parseStartingTimestamp(right)?.getTime() || Number.MAX_SAFE_INTEGER
      return leftDate - rightDate
    })
    .slice(0, 12)
  const upcomingAndLiveCandidates = [...liveCandidates, ...upcomingCandidates]

  const fixtures = new Map()
  for (const fixture of [...completedCandidates, ...upcomingAndLiveCandidates]) {
    fixtures.set(String(fixture.id), fixture)
  }

  let synced = 0
  let newBalls = 0
  for (const lightweightFixture of fixtures.values()) {
    try {
      const detailedResponse = await getFixture(lightweightFixture.id, { include: true })
      const fixture = detailedResponse?.data || lightweightFixture
      const result = await syncFixture(fixture)
      synced += 1
      newBalls += result.newBallCount
    } catch (error) {
      if (error.statusCode === 503) throw error
      if ([502, 504].includes(error.statusCode)) continue
      throw error
    }
  }
  return { synced, newBalls }
}

async function startSportmonksSync() {
  if (syncStarted) return
  syncStarted = true
  const intervalMs = Math.min(
    30000,
    Math.max(2000, Number(process.env.SPORTMONKS_POLL_INTERVAL_MS) || 3000)
  )
  const discoveryIntervalMs = Math.min(
    300000,
    Math.max(30000, Number(process.env.SPORTMONKS_DISCOVERY_INTERVAL_MS) || 60000)
  )

  const runSync = () => {
    if (syncRunning || Date.now() < syncCooldownUntil) return
    syncRunning = true
    void syncLiveSportmonksMatches()
      .catch((error) => {
        if (error.statusCode === 503) {
          syncCooldownUntil = Date.now() + 300000
          console.error('[Sportmonks] sync paused for 5 minutes after a rate limit or temporary service failure.')
        } else {
          const providerStatus = Number.isInteger(error.providerStatusCode)
            ? ` providerStatus=${error.providerStatusCode}`
            : ''
          console.error(`[Sportmonks] sync failed:${providerStatus} ${error.message || 'Provider unavailable'}`)
        }
      })
      .finally(() => {
        syncRunning = false
      })
  }

  syncTimer = setInterval(() => {
    runSync()
  }, intervalMs)
  syncTimer.unref?.()
  discoveryTimer = setInterval(() => {
    if (discoveryRunning || Date.now() < syncCooldownUntil) return
    discoveryRunning = true
    void syncSportmonksMatches()
      .catch((error) => {
        const providerStatus = Number.isInteger(error.providerStatusCode)
          ? ` providerStatus=${error.providerStatusCode}`
          : ''
        console.error(`[Sportmonks] discovery sync failed:${providerStatus} ${error.message || 'Provider unavailable'}`)
      })
      .finally(() => {
        discoveryRunning = false
      })
  }, discoveryIntervalMs)
  discoveryTimer.unref?.()
  runSync()
}

async function stopSportmonksSync() {
  syncStarted = false
  syncCooldownUntil = 0
  if (syncTimer) {
    clearInterval(syncTimer)
    syncTimer = null
  }
  if (discoveryTimer) {
    clearInterval(discoveryTimer)
    discoveryTimer = null
  }
}

module.exports = {
  normalizeBall,
  normalizeInnings,
  normalizeStatus,
  normalizeTeam,
  deriveOversLimit,
  deriveCurrentInnings,
  formatOvers,
  oversToLegalBalls,
  parseProviderTimestamp,
  parseStartingTimestamp,
  startSportmonksSync,
  stopSportmonksSync,
  syncFixture,
  syncLiveSportmonksMatches,
  syncSportmonksMatches,
}
