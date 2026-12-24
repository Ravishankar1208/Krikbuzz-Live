const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const { publishCommentary } = require('../sockets/matchSocket')
const { generateBallCommentary } = require('./aiService')

const generationsInFlight = new Map()

function formatRunCount(runs) {
  return `${runs} run${runs === 1 ? '' : 's'}`
}

function createCommentaryText(ball) {
  const totalRuns = Number.isSafeInteger(ball.totalRuns) ? ball.totalRuns : 0
  const batterRuns = Number.isSafeInteger(ball.batterRuns) ? ball.batterRuns : 0
  const batter = typeof ball.batter === 'string' && ball.batter.trim()
    ? ball.batter.trim()
    : null
  const extras = ball.extras || {}
  const extraDetails = [
    extras.wides > 0 && `${extras.wides} wide${extras.wides === 1 ? '' : 's'}`,
    extras.noBalls > 0 && `${extras.noBalls} no-ball${extras.noBalls === 1 ? '' : 's'}`,
    extras.byes > 0 && `${extras.byes} bye${extras.byes === 1 ? '' : 's'}`,
    extras.legByes > 0 && `${extras.legByes} leg-bye${extras.legByes === 1 ? '' : 's'}`,
    extras.penalty > 0 && `${extras.penalty} penalty run${extras.penalty === 1 ? '' : 's'}`,
  ].filter(Boolean)

  if (ball.wicket?.isWicket) {
    const playerOut = ball.wicket.playerOut || batter
    const dismissal = ball.wicket.kind ? ` (${ball.wicket.kind})` : ''
    const player = playerOut ? `${playerOut} is out` : 'Wicket recorded'
    const runs = totalRuns > 0 ? `; ${formatRunCount(totalRuns)} on the delivery` : ''
    return `Wicket: ${player}${dismissal}${runs}.`
  }

  if (totalRuns === 0) {
    return `No runs recorded${batter ? ` from ${batter}` : ''}.`
  }

  if (extraDetails.length > 0) {
    return `${formatRunCount(totalRuns)} recorded, including ${extraDetails.join(' and ')}.`
  }

  return `${formatRunCount(batterRuns)} recorded${batter ? ` for ${batter}` : ''}.`
}

function getCommentaryFields(ball) {
  return {
    matchId: ball.matchId,
    seq: ball.seq,
    innings: ball.innings,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
  }
}

async function ensurePendingCommentary(ball) {
  try {
    return await Commentary.findOneAndUpdate(
      { matchId: ball.matchId, seq: ball.seq },
      {
        $setOnInsert: {
          ...getCommentaryFields(ball),
          status: 'pending',
          source: 'rule-based',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    )
  } catch (error) {
    if (error.code !== 11000) throw error
    const existing = await Commentary.findOne({ matchId: ball.matchId, seq: ball.seq })
    if (!existing) throw error
    return existing
  }
}

async function generateAndSaveCommentaryOnce(ball) {
  const pending = await ensurePendingCommentary(ball)
  if (pending.status === 'ready') return pending

  const attempts = Math.min(3, (pending.attempts || 0) + 1)
  await Commentary.updateOne(
    { matchId: ball.matchId, seq: ball.seq },
    { $set: { attempts } }
  )

  let text = null
  let source = 'rule-based'
  try {
    text = await generateBallCommentary(ball)
    source = 'ai'
  } catch (_error) {
    text = createCommentaryText(ball)
  }

  const commentary = await Commentary.findOneAndUpdate(
    {
      matchId: ball.matchId,
      seq: ball.seq,
      status: { $in: ['pending', 'failed'] },
    },
    {
      $set: {
        status: 'ready',
        text,
        source,
      },
    },
    { returnDocument: 'after' }
  )

  if (commentary) {
    publishCommentary(commentary.toObject())
  }
  return commentary
}

function generateAndSaveCommentary(ball) {
  const key = `${ball.matchId}:${ball.seq}`
  const existing = generationsInFlight.get(key)
  if (existing) return existing

  const generation = generateAndSaveCommentaryOnce(ball)
    .finally(() => generationsInFlight.delete(key))
  generationsInFlight.set(key, generation)
  return generation
}

async function saveFailedCommentary(ball) {
  const commentary = await Commentary.findOneAndUpdate(
    { matchId: ball.matchId, seq: ball.seq, status: { $ne: 'ready' } },
    {
      $setOnInsert: {
        ...getCommentaryFields(ball),
      },
      $set: {
        status: 'failed',
        text: null,
        source: 'rule-based',
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  )

  if (commentary) {
    publishCommentary(commentary.toObject())
  }
  return commentary
}

function scheduleCommentaryGeneration(ball) {
  setImmediate(() => {
    void generateAndSaveCommentary(ball).catch(async (error) => {
      console.error(`[Commentary] generation failed for seq ${ball.seq}: ${error.name || 'Error'}`)
      try {
        await saveFailedCommentary(ball)
      } catch (saveError) {
        console.error(`[Commentary] failure state could not be saved for seq ${ball.seq}: ${saveError.name || 'Error'}`)
      }
    })
  })
}

async function backfillMatchCommentary(matchId) {
  const [balls, entries] = await Promise.all([
    Ball.find({ matchId }).sort({ seq: 1 }).lean(),
    Commentary.find({ matchId }).select('seq status').lean(),
  ])
  const commentaryBySeq = new Map(entries.map((entry) => [entry.seq, entry]))

  for (const ball of balls) {
    const entry = commentaryBySeq.get(ball.seq)
    if (!entry || entry.status === 'pending' || entry.status === 'failed') {
      scheduleCommentaryGeneration(ball)
    }
  }
}

module.exports = {
  backfillMatchCommentary,
  createCommentaryText,
  scheduleCommentaryGeneration,
}
