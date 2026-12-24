const deliveryTypes = new Set(['normal', 'wide', 'no-ball', 'bye', 'leg-bye'])

const extraFields = ['wides', 'noBalls', 'byes', 'legByes', 'penalty']

function formatOvers(legalBalls) {
  return Math.floor(legalBalls / 6) + (legalBalls % 6) / 10
}

function getDeliveryPosition(legalBalls) {
  const overIndex = Math.floor(legalBalls / 6)
  const legalBallNumber = legalBalls % 6 + 1
  return {
    overIndex,
    legalBallNumber,
    overNumber: overIndex + 1,
    ballNumber: legalBallNumber,
  }
}

function getPlayers(match, teamIndex, role) {
  const team = match.teams && match.teams[teamIndex]
  const players = team && Array.isArray(team.players) ? team.players : []
  if (players.length > 0) return players

  const teamName = (team && (team.shortName || team.name)) || `Team ${teamIndex + 1}`
  const playerCount = role === 'batters' ? 11 : 5
  return Array.from({ length: playerCount }, (_value, index) => `${teamName} ${role === 'batters' ? 'Batter' : 'Bowler'} ${index + 1}`)
}

function readExtras(delivery) {
  const supplied = delivery.extras || {}
  const extras = {}

  for (const field of extraFields) {
    const value = supplied[field] == null ? 0 : supplied[field]
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError(`${field} must be a non-negative integer.`)
    }
    extras[field] = value
  }

  if (delivery.deliveryType === 'wide' && extras.wides === 0) {
    extras.wides = 1
  }
  if (delivery.deliveryType === 'no-ball' && extras.noBalls === 0) {
    extras.noBalls = 1
  }
  if (delivery.deliveryType === 'bye' && extras.byes === 0) {
    extras.byes = 1
  }
  if (delivery.deliveryType === 'leg-bye' && extras.legByes === 0) {
    extras.legByes = 1
  }

  extras.total = extraFields.reduce((total, field) => total + extras[field], 0)
  return extras
}

function getStrikeRuns(delivery, batterRuns, extras) {
  if (delivery.deliveryType === 'wide') {
    return extras.wides - 1
  }
  if (delivery.deliveryType === 'no-ball') {
    return batterRuns + extras.byes + extras.legByes
  }
  return batterRuns + extras.byes + extras.legByes
}

function validateDeliveryRuns(delivery, batterRuns, extras) {
  const { deliveryType } = delivery
  if (
    deliveryType === 'normal' &&
    (extras.wides || extras.noBalls || extras.byes || extras.legByes)
  ) {
    throw new TypeError('Normal deliveries cannot contain wide, no-ball, bye, or leg-bye extras.')
  }
  if (
    deliveryType === 'wide' &&
    (batterRuns || extras.noBalls || extras.byes || extras.legByes)
  ) {
    throw new TypeError('Wide deliveries cannot contain batter runs or other delivery extras.')
  }
  if (
    deliveryType === 'no-ball' &&
    (!extras.noBalls || extras.wides || (batterRuns && (extras.byes || extras.legByes)))
  ) {
    throw new TypeError('No-ball delivery extras are inconsistent.')
  }
  if (
    deliveryType === 'bye' &&
    (!extras.byes || batterRuns || extras.wides || extras.noBalls || extras.legByes)
  ) {
    throw new TypeError('Bye delivery extras are inconsistent.')
  }
  if (
    deliveryType === 'leg-bye' &&
    (!extras.legByes || batterRuns || extras.wides || extras.noBalls || extras.byes)
  ) {
    throw new TypeError('Leg-bye delivery extras are inconsistent.')
  }
}

function addInningsSummary(inningsScores, summary) {
  return [
    ...inningsScores.filter((score) => score.innings !== summary.innings),
    summary,
  ]
}

function applyDelivery(match, delivery) {
  if (!deliveryTypes.has(delivery.deliveryType)) {
    throw new TypeError('Unsupported delivery type.')
  }

  const batterRuns = delivery.batterRuns == null ? 0 : delivery.batterRuns
  if (!Number.isSafeInteger(batterRuns) || batterRuns < 0) {
    throw new TypeError('Batter runs must be a non-negative integer.')
  }

  const extras = readExtras(delivery)
  validateDeliveryRuns(delivery, batterRuns, extras)
  const totalRuns = batterRuns + extras.total
  const strikeRuns = getStrikeRuns(delivery, batterRuns, extras)
  const wicket = {
    isWicket: Boolean(delivery.wicket && delivery.wicket.isWicket),
    kind: delivery.wicket && delivery.wicket.kind ? delivery.wicket.kind : null,
    playerOut: delivery.wicket && delivery.wicket.playerOut ? delivery.wicket.playerOut : null,
  }

  const innings = match.currentInnings || 1
  const battingTeamIndex = (innings - 1) % 2
  const bowlingTeamIndex = 1 - battingTeamIndex
  const previousLegalBalls = match.legalBalls || 0
  const isLegal = delivery.deliveryType !== 'wide' && delivery.deliveryType !== 'no-ball'
  const legalBalls = previousLegalBalls + (isLegal ? 1 : 0)
  const currentScore = (match.currentScore || 0) + totalRuns
  const wickets = Math.min(10, (match.wickets || 0) + (wicket.isWicket ? 1 : 0))
  const oversPerInnings = Number.isSafeInteger(match.oversPerInnings) &&
    match.oversPerInnings > 0
    ? match.oversPerInnings
    : null
  const battingPlayers = getPlayers(match, battingTeamIndex, 'batters')
  const bowlingPlayers = getPlayers(match, bowlingTeamIndex, 'bowlers')
  let currentBatsman = match.currentBatsman || battingPlayers[0]
  let nonStriker = match.nonStriker || battingPlayers[1]
  let currentBowler = match.currentBowler || bowlingPlayers[0]

  if (wicket.isWicket && wickets < 10) {
    currentBatsman = battingPlayers[wickets + 1] || `${battingPlayers[0]} Batter ${wickets + 1}`
  } else if (strikeRuns % 2 === 1) {
    ;[currentBatsman, nonStriker] = [nonStriker, currentBatsman]
  }

  if (isLegal && legalBalls > 0 && legalBalls % 6 === 0) {
    ;[currentBatsman, nonStriker] = [nonStriker, currentBatsman]
    currentBowler = bowlingPlayers[(legalBalls / 6) % bowlingPlayers.length]
  }

  const overs = formatOvers(legalBalls)
  const currentRunRate = legalBalls > 0
    ? Number((currentScore * 6 / legalBalls).toFixed(2))
    : 0
  const targetReached = innings === 2 &&
    match.currentTarget != null &&
    currentScore >= match.currentTarget
  const inningsComplete = wickets >= 10 ||
    (oversPerInnings != null && legalBalls >= oversPerInnings * 6)
  const ended = targetReached || inningsComplete
  const inningsScores = Array.from(match.inningsScores || [], (score) => (
    typeof score.toObject === 'function' ? score.toObject() : { ...score }
  ))
  const updates = {
    currentInnings: innings,
    currentScore,
    legalBalls,
    wickets,
    overs,
    currentRunRate,
    currentBatsman,
    nonStriker,
    currentBowler,
    inningsScores,
  }

  if (ended) {
    updates.inningsScores = addInningsSummary(inningsScores, {
      innings,
      battingTeamIndex,
      runs: currentScore,
      wickets,
      legalBalls,
      overs,
    })

    if (innings === 1) {
      const nextBattingPlayers = getPlayers(match, 1, 'batters')
      const nextBowlingPlayers = getPlayers(match, 0, 'bowlers')
      Object.assign(updates, {
        currentInnings: 2,
        currentScore: 0,
        legalBalls: 0,
        wickets: 0,
        overs: 0,
        currentRunRate: 0,
        currentTarget: currentScore + 1,
        currentBatsman: nextBattingPlayers[0],
        nonStriker: nextBattingPlayers[1],
        currentBowler: nextBowlingPlayers[0],
        status: 'live',
      })
    } else {
      updates.status = 'completed'
    }
  }

  return {
    ball: {
      batterRuns,
      extras,
      totalRuns,
      wicket,
      deliveryType: delivery.deliveryType,
    },
    match: updates,
  }
}

module.exports = { applyDelivery, formatOvers, getDeliveryPosition }
