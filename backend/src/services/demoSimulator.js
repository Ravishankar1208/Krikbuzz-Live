const { randomUUID } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const Match = require('../models/Match')
const { publishBall } = require('../sockets/matchSocket')
const { applyDelivery, getDeliveryPosition } = require('./scoreService')
const { backfillMatchCommentary, scheduleCommentaryGeneration } = require('./commentaryService')
const { schedulePredictionProcessing } = require('./predictionService')

const MATCH_ID = 'demo'
const DEMO_OVERS_PER_INNINGS = 20
const DELIVERY_INTERVAL_MS = 1000
const COMPLETED_RESULT_GRACE_MS = 15000
const SIMULATOR_LEASE_MS = 10000
const SIMULATOR_RETRY_MS = 5000
const SIMULATOR_OWNER_ID = randomUUID()

const demoTeams = [
  {
    name: 'Harbour Hawks',
    shortName: 'HH',
    players: Array.from({ length: 11 }, (_value, index) => `Harbour Hawks Player ${index + 1}`),
  },
  {
    name: 'Metro Strikers',
    shortName: 'MS',
    players: Array.from({ length: 11 }, (_value, index) => `Metro Strikers Player ${index + 1}`),
  },
]

const outcomeWeights = [
  { outcome: 'dot', weight: 30 },
  { outcome: 'single', weight: 30 },
  { outcome: 'double', weight: 10 },
  { outcome: 'triple', weight: 1 },
  { outcome: 'four', weight: 13 },
  { outcome: 'six', weight: 6 },
  { outcome: 'wicket', weight: 5 },
  { outcome: 'wide', weight: 2 },
  { outcome: 'no-ball', weight: 1 },
  { outcome: 'bye', weight: 1 },
  { outcome: 'leg-bye', weight: 1 },
]

let simulatorStarted = false
let simulatorStarting = false
let simulatorRunning = false
let simulatorLeaseHeld = false
let simulatorTimer = null
let simulatorRetryTimer = null
let demoResetTimer = null

function createDemoDelivery(random = Math.random) {
  const roll = random() * 100
  let total = 0
  let outcome = outcomeWeights[outcomeWeights.length - 1].outcome

  for (const weightedOutcome of outcomeWeights) {
    total += weightedOutcome.weight
    if (roll < total) {
      outcome = weightedOutcome.outcome
      break
    }
  }

  if (outcome === 'wicket') {
    const kinds = ['bowled', 'caught', 'lbw', 'runOut']
    return {
      deliveryType: 'normal',
      batterRuns: 0,
      extras: {},
      wicket: {
        isWicket: true,
        kind: kinds[Math.floor(random() * kinds.length)],
      },
    }
  }

  const runOutcomes = {
    dot: { deliveryType: 'normal', batterRuns: 0 },
    single: { deliveryType: 'normal', batterRuns: 1 },
    double: { deliveryType: 'normal', batterRuns: 2 },
    triple: { deliveryType: 'normal', batterRuns: 3 },
    four: { deliveryType: 'normal', batterRuns: 4 },
    six: { deliveryType: 'normal', batterRuns: 6 },
    wide: { deliveryType: 'wide', batterRuns: 0, extras: { wides: 1 } },
    'no-ball': { deliveryType: 'no-ball', batterRuns: 0, extras: { noBalls: 1 } },
    bye: { deliveryType: 'bye', batterRuns: 0, extras: { byes: 1 } },
    'leg-bye': { deliveryType: 'leg-bye', batterRuns: 0, extras: { legByes: 1 } },
  }

  return {
    ...runOutcomes[outcome],
    extras: runOutcomes[outcome].extras || {},
    wicket: { isWicket: false },
  }
}

function activeCycleState(
  match,
  inningsScores = match.inningsScores,
  cycleNumber = match.cycleNumber || 1,
  cycleStartSeq = match.cycleStartSeq || 1
) {
  const firstTeam = match.teams[0]
  const secondTeam = match.teams[1]
  return {
    teams: match.teams,
    cycleNumber,
    cycleStartSeq,
    oversPerInnings: match.oversPerInnings || DEMO_OVERS_PER_INNINGS,
    status: 'live',
    currentInnings: 1,
    currentScore: 0,
    legalBalls: 0,
    wickets: 0,
    overs: 0,
    currentRunRate: 0,
    currentTarget: null,
    currentBatsman: firstTeam.players[0] || demoTeams[0].players[0],
    nonStriker: firstTeam.players[1] || demoTeams[0].players[1],
    currentBowler: secondTeam.players[0] || demoTeams[1].players[0],
    inningsScores: Array.from(inningsScores || [], (score) => (
      typeof score.toObject === 'function' ? score.toObject() : { ...score }
    )),
  }
}

function getCyclePosition(balls) {
  let cycleNumber = 1
  let cycleStartSeq = balls.length > 0 ? balls[0].seq : 1

  for (let index = 1; index < balls.length; index += 1) {
    if (balls[index - 1].innings === 2 && balls[index].innings === 1) {
      cycleNumber += 1
      cycleStartSeq = balls[index].seq
    }
  }

  return { cycleNumber, cycleStartSeq }
}

function currentCycleBalls(balls) {
  let startIndex = 0
  for (let index = 1; index < balls.length; index += 1) {
    if (balls[index - 1].innings === 2 && balls[index].innings === 1) {
      startIndex = index
    }
  }
  return balls.slice(startIndex)
}

function toPlain(value) {
  if (Array.isArray(value)) return value.map(toPlain)
  if (value && typeof value.toObject === 'function') return toPlain(value.toObject())
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toPlain(item)]))
  }
  return value
}

function hasMatchStateChanged(match, nextState) {
  const currentState = match.toObject()
  return Object.entries(nextState).some(([field, value]) => (
    !isDeepStrictEqual(currentState[field], toPlain(value))
  ))
}

async function ensureDemoMatch() {
  const match = await findOrCreateDemoMatch()

  let changed = false
  const shouldReplayBalls = match.status === 'live'
  for (let index = 0; index < demoTeams.length; index += 1) {
    if (!match.teams[index].players || match.teams[index].players.length === 0) {
      match.teams[index].players = demoTeams[index].players
      changed = true
    }
  }
  if (match.oversPerInnings !== DEMO_OVERS_PER_INNINGS) {
    match.oversPerInnings = DEMO_OVERS_PER_INNINGS
    changed = true
  }

  const balls = await Ball.find({ matchId: MATCH_ID }).sort({ seq: 1 }).lean()
  const cyclePosition = getCyclePosition(balls)
  if (match.status !== 'live') {
    const completedCycle = match.status === 'completed'
    const latestBallSeq = balls.length > 0 ? balls[balls.length - 1].seq : match.lastBallSeq || 0
    Object.assign(
      match,
      activeCycleState(
        match,
        match.inningsScores,
        cyclePosition.cycleNumber + (completedCycle ? 1 : 0),
        completedCycle ? latestBallSeq + 1 : cyclePosition.cycleStartSeq
      )
    )
    changed = true
  }

  const latestBallSeq = balls.length > 0 ? balls[balls.length - 1].seq : 0
  const latestSeq = Math.max(match.lastBallSeq || 0, latestBallSeq)
  if ((match.lastBallSeq || 0) < latestSeq) {
    match.lastBallSeq = latestSeq
    changed = true
  }

  if (shouldReplayBalls && balls.length > 0) {
    let state = activeCycleState(
      match,
      match.inningsScores,
      cyclePosition.cycleNumber,
      cyclePosition.cycleStartSeq
    )
    for (const ball of currentCycleBalls(balls)) {
      if (state.status === 'completed') break
      const result = applyDelivery(state, ball)
      state = { ...state, ...result.match }
      state.lastBallSeq = latestSeq
    }
    if (state.status === 'completed') {
      state = activeCycleState(
        state,
        state.inningsScores,
        cyclePosition.cycleNumber + 1,
        latestSeq + 1
      )
      state.lastBallSeq = latestSeq
    }
    if (hasMatchStateChanged(match, state)) {
      Object.assign(match, state)
      changed = true
    }
  } else if (match.status === 'live') {
    if (!match.currentBatsman) {
      match.currentBatsman = match.teams[0].players[0]
      changed = true
    }
    if (!match.nonStriker) {
      match.nonStriker = match.teams[0].players[1]
      changed = true
    }
    if (!match.currentBowler) {
      match.currentBowler = match.teams[1].players[0]
      changed = true
    }
  }

  if (changed) await match.save()
  return match
}

async function findOrCreateDemoMatch() {
  return Match.findOneAndUpdate(
    { matchId: MATCH_ID },
    {
      $setOnInsert: {
        matchId: MATCH_ID,
        teams: demoTeams,
        status: 'live',
        currentInnings: 1,
        currentScore: 0,
        legalBalls: 0,
        wickets: 0,
        overs: 0,
        currentRunRate: 0,
        currentTarget: null,
        oversPerInnings: DEMO_OVERS_PER_INNINGS,
        currentBatsman: demoTeams[0].players[0],
        nonStriker: demoTeams[0].players[1],
        currentBowler: demoTeams[1].players[0],
        cycleNumber: 1,
        cycleStartSeq: 1,
        inningsScores: [],
        lastBallSeq: 0,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
      timestamps: false,
    }
  )
}

async function acquireSimulatorLease() {
  const now = new Date()
  const lease = await Match.findOneAndUpdate(
    {
      matchId: MATCH_ID,
      $or: [
        { simulatorLeaseUntil: { $exists: false } },
        { simulatorLeaseUntil: null },
        { simulatorLeaseUntil: { $lte: now } },
        { simulatorLeaseId: SIMULATOR_OWNER_ID },
      ],
    },
    {
      $set: {
        simulatorLeaseId: SIMULATOR_OWNER_ID,
        simulatorLeaseUntil: new Date(now.getTime() + SIMULATOR_LEASE_MS),
      },
    },
    { returnDocument: 'after' }
  )
  return Boolean(lease)
}

async function renewSimulatorLease() {
  const now = new Date()
  const lease = await Match.findOneAndUpdate(
    { matchId: MATCH_ID, simulatorLeaseId: SIMULATOR_OWNER_ID },
    { $set: { simulatorLeaseUntil: new Date(now.getTime() + SIMULATOR_LEASE_MS) } },
    { returnDocument: 'after' }
  )
  return Boolean(lease)
}

async function archiveCompletedCycle(match, matchState, cycleNumber, finalBallSeq) {
  return null
}

async function releaseSimulatorLease() {
  if (!simulatorLeaseHeld) return

  simulatorLeaseHeld = false
  await Match.updateOne(
    { matchId: MATCH_ID, simulatorLeaseId: SIMULATOR_OWNER_ID },
    { $set: { simulatorLeaseId: null, simulatorLeaseUntil: null } }
  )
}

async function cleanupLegacyDemoArchives() {
  if (Match.db.readyState !== 1) return
  const archivedMatches = await Match.find({ matchId: /^demo-cycle-/ })
    .select('matchId')
    .lean()
  if (archivedMatches.length === 0) return
  const archivedIds = archivedMatches.map((match) => match.matchId)
  await Ball.deleteMany({ matchId: { $in: archivedIds } })
  await Commentary.deleteMany({ matchId: { $in: archivedIds } })
  await Match.deleteMany({ matchId: { $in: archivedIds } })
  console.log(`[Demo cleanup] removed ${archivedMatches.length} legacy demo archive matches`)
}

async function resetDemoMatchForNextCycle(completedMatch) {
  if (!completedMatch) return false
  const current = await Match.findOne({ matchId: MATCH_ID }).lean()
  if (!current || current.status !== 'completed') return false

  await Promise.all([
    Ball.deleteMany({ matchId: MATCH_ID }),
    Commentary.deleteMany({ matchId: MATCH_ID }),
  ])

  const nextCycle = (current.cycleNumber || 1) + 1
  const nextSequence = current.lastBallSeq || 0
  const nextState = activeCycleState(
    current,
    [],
    nextCycle,
    nextSequence + 1
  )
  const reset = await Match.findOneAndUpdate(
    { matchId: MATCH_ID, status: 'completed' },
    {
      $set: {
        ...nextState,
        status: 'live',
        winner: null,
        result: null,
        completedAt: null,
        lastBallSeq: nextSequence,
      },
      $unset: {
        simulatorLeaseId: 1,
        simulatorLeaseUntil: 1,
      },
    },
    { runValidators: true, returnDocument: 'after' }
  )
  if (!reset) return false
  console.log(`[Demo cleanup] reset demo match for cycle ${nextCycle}`)
  return true
}

async function cleanupCompletedDemoData(completedMatch) {
  if (!completedMatch || completedMatch.matchId !== MATCH_ID) return false
  const current = await Match.findOne({ matchId: MATCH_ID }).lean()
  if (!current || current.status !== 'completed') return false
  return resetDemoMatchForNextCycle(current)
}

function scheduleCompletedDemoReset(completedMatch) {
  if (demoResetTimer) return
  demoResetTimer = setTimeout(() => {
    demoResetTimer = null
    void (async () => {
      try {
        await cleanupCompletedDemoData(completedMatch)
        await releaseSimulatorLease()
        await startDemoSimulator()
      } catch (error) {
        console.error(`[Demo cleanup] reset failed: ${error.name || 'Error'} code=${error.code || ''}`)
        scheduleSimulatorRetry()
      }
    })()
  }, COMPLETED_RESULT_GRACE_MS)
  demoResetTimer.unref?.()
}

function scheduleSimulatorRetry() {
  if (simulatorStarted || simulatorStarting || simulatorRetryTimer) return

  simulatorRetryTimer = setTimeout(() => {
    simulatorRetryTimer = null
    void startDemoSimulator().catch((error) => {
      console.error(`[Demo simulator] restart failed: ${error.name || 'Error'}`)
      scheduleSimulatorRetry()
    })
  }, SIMULATOR_RETRY_MS)
}

function logMongoDeliveryError(error) {
  const mongoError = error.originalError || error
  const diagnostics = {
    name: mongoError.name || error.name || 'MongoError',
    code: mongoError.code || error.code || null,
    codeName: mongoError.codeName || error.codeName || null,
    keyFields: mongoError.keyPattern ? Object.keys(mongoError.keyPattern) : null,
    validationFields: mongoError.errors ? Object.keys(mongoError.errors) : null,
  }
  console.error(`[Demo simulator] delivery MongoDB failure: ${JSON.stringify(diagnostics)}`)
}

async function runDemoDelivery(random = Math.random, leaseOwner = null) {
  const match = await Match.findOne({ matchId: MATCH_ID })
  if (!match) return false
  if (match.status !== 'live') {
    return false
  }

  const latestBall = await Ball.findOne({ matchId: MATCH_ID })
    .sort({ seq: -1 })
    .select('seq')
    .lean()
  let sequence = Math.max(match.lastBallSeq || 0, latestBall ? latestBall.seq : 0) + 1
  const position = getDeliveryPosition(match.legalBalls || 0)
  const batter = match.currentBatsman || match.teams[0].players[0]
  const bowlingTeamIndex = ((match.currentInnings || 1) - 1) % 2 === 0 ? 1 : 0
  const bowler = match.currentBowler || match.teams[bowlingTeamIndex].players[0]
  const delivery = createDemoDelivery(random)
  if (delivery.wicket.isWicket) {
    delivery.wicket.playerOut = batter
  }

  const result = applyDelivery(match, delivery)
  let matchState = result.match
  const ball = new Ball({
    match: match._id,
    matchId: MATCH_ID,
    cycleNumber: match.cycleNumber || 1,
    seq: sequence,
    innings: match.currentInnings || 1,
    ...position,
    batter,
    bowler,
    ...result.ball,
  })

  let savedBall
  try {
    savedBall = await ball.save()
  } catch (error) {
    if (error?.code !== 11000) throw error
    for (let attempt = 0; attempt < 3 && !savedBall; attempt += 1) {
      const nextLatestBall = await Ball.findOne({ matchId: MATCH_ID })
        .sort({ seq: -1 })
        .select('seq')
        .lean()
      sequence = Math.max(match.lastBallSeq || 0, nextLatestBall ? nextLatestBall.seq : 0) + 1
      ball.seq = sequence
      try {
        savedBall = await ball.save()
      } catch (retryError) {
        if (retryError?.code !== 11000) throw retryError
      }
    }
    if (!savedBall) {
      error.codeName = error.codeName || 'DuplicateKey'
      error.keyPattern = error.keyPattern || { matchId: 1, seq: 1 }
      throw error
    }
  }
  let updatedMatch

  if (matchState.status === 'completed') {
    const inningsScores = matchState.inningsScores || []
    const first = inningsScores.find((score) => score.innings === 1)
    const second = inningsScores.find((score) => score.innings === 2)
    let winner = null
    let result = 'Match completed'
    if (first && second) {
      if (second.runs > first.runs) {
        winner = match.teams[1].name
        result = `${winner} won by ${10 - second.wickets} wicket${10 - second.wickets === 1 ? '' : 's'}`
      } else if (second.runs < first.runs) {
        winner = match.teams[0].name
        const margin = first.runs - second.runs
        result = `${winner} won by ${margin} run${margin === 1 ? '' : 's'}`
      } else {
        result = 'Match tied'
      }
    }
    matchState.winner = winner
    matchState.result = result
    matchState.completedAt = new Date()
  }

  try {
    updatedMatch = await Match.findOneAndUpdate(
      { matchId: MATCH_ID, ...(leaseOwner ? { simulatorLeaseId: leaseOwner } : {}) },
      {
        $set: matchState,
        $max: { lastBallSeq: sequence },
      },
      { runValidators: true, returnDocument: 'after' }
    )
    if (!updatedMatch) {
      throw new Error('Demo match disappeared before its score could be updated.')
    }
  } catch (error) {
    error.ballPersisted = true
    try {
      await Ball.deleteOne({ _id: savedBall._id })
    } catch (rollbackError) {
      error.matchUpdateRollbackError = {
        name: rollbackError.name,
        code: rollbackError.code,
        codeName: rollbackError.codeName,
        message: rollbackError.message,
      }
    }
    throw error
  }

  publishBall(savedBall, updatedMatch)
  scheduleCommentaryGeneration(savedBall)
  if (updatedMatch.status === 'completed') {
    scheduleCompletedDemoReset(updatedMatch)
  }
  schedulePredictionProcessing(savedBall, {
    inningsEnded: (
      result.match.currentInnings !== (match.currentInnings || 1) ||
      result.match.status === 'completed'
    ),
    matchEnded: result.match.status === 'completed',
  })
  return true
}

async function runSimulatorLoop() {
  if (!simulatorStarted || simulatorRunning) return

  simulatorRunning = true
  const cycleStartedAt = Date.now()
  let shouldContinue = false
  try {
    if (!await renewSimulatorLease()) {
      simulatorStarted = false
      simulatorLeaseHeld = false
      scheduleSimulatorRetry()
      return
    }
    shouldContinue = await runDemoDelivery(Math.random, SIMULATOR_OWNER_ID)
  } catch (error) {
    if (error?.code != null || error?.name?.includes('Mongo') || error?.errors) {
      logMongoDeliveryError(error)
    } else {
      console.error(`[Demo simulator] delivery failed: ${error.name || 'Error'}`)
    }
    shouldContinue = true
  } finally {
    simulatorRunning = false
  }

  if (!simulatorStarted) return
  if (!shouldContinue) {
    simulatorStarted = false
    try {
      await releaseSimulatorLease()
    } catch (error) {
      console.error(`[Demo simulator] lease release failed: ${error.name || 'Error'}`)
    }
    const completedMatch = await Match.findOne({ matchId: MATCH_ID })
      .select('status')
      .lean()
    if (completedMatch?.status !== 'completed') {
      scheduleSimulatorRetry()
    }
    return
  }

  const delay = Math.max(0, DELIVERY_INTERVAL_MS - (Date.now() - cycleStartedAt))
  simulatorTimer = setTimeout(runSimulatorLoop, delay)
}

async function startDemoSimulator() {
  if (simulatorStarted || simulatorStarting || simulatorRunning) return

  simulatorStarting = true
  try {
    await findOrCreateDemoMatch()
    await cleanupLegacyDemoArchives()
    simulatorLeaseHeld = await acquireSimulatorLease()
    if (!simulatorLeaseHeld) {
      return
    }
    await ensureDemoMatch()
    void backfillMatchCommentary(MATCH_ID).catch((error) => {
      console.error(`[Commentary] backfill failed: ${error.name || 'Error'}`)
    })
    if (simulatorRetryTimer) {
      clearTimeout(simulatorRetryTimer)
      simulatorRetryTimer = null
    }
    if (demoResetTimer) {
      clearTimeout(demoResetTimer)
      demoResetTimer = null
    }
    simulatorStarted = true
    void runSimulatorLoop()
  } catch (error) {
    try {
      await releaseSimulatorLease()
    } catch (releaseError) {
      console.error(`[Demo simulator] lease release failed: ${releaseError.name || 'Error'}`)
    }
    throw error
  } finally {
    simulatorStarting = false
    if (!simulatorStarted && !simulatorLeaseHeld) {
      scheduleSimulatorRetry()
    }
  }
}

async function stopDemoSimulator() {
  simulatorStarted = false
  if (simulatorTimer) {
    clearTimeout(simulatorTimer)
    simulatorTimer = null
  }
  if (simulatorRetryTimer) {
    clearTimeout(simulatorRetryTimer)
    simulatorRetryTimer = null
  }
  while (simulatorRunning) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await releaseSimulatorLease()
}

module.exports = {
  DELIVERY_INTERVAL_MS,
  COMPLETED_RESULT_GRACE_MS,
  DEMO_OVERS_PER_INNINGS,
  cleanupCompletedDemoData,
  cleanupLegacyDemoArchives,
  createDemoDelivery,
  ensureDemoMatch,
  outcomeWeights,
  runDemoDelivery,
  startDemoSimulator,
  stopDemoSimulator,
}
