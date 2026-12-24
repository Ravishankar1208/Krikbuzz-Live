export const predictionBuckets = [
  { value: '0-5', label: '0-5 Runs' },
  { value: '6-10', label: '6-10 Runs' },
  { value: '11+', label: '11+ Runs' },
]

export function getCurrentOver(match) {
  return Math.floor((match?.legalBalls || 0) / 6) + 1
}

export function getCurrentCycleNumber(match, latestBall) {
  if (Number.isSafeInteger(match?.cycleNumber)) {
    return match.cycleNumber
  }

  const lastCycleNumber = Number.isSafeInteger(latestBall?.cycleNumber)
    ? latestBall.cycleNumber
    : 1
  const hasResetWithoutANewDelivery = (
    match?.status === 'live' &&
    match.currentInnings === 1 &&
    (match.legalBalls || 0) === 0 &&
    (match.currentScore || 0) === 0 &&
    latestBall?.innings === 2
  )

  return lastCycleNumber + (hasResetWithoutANewDelivery ? 1 : 0)
}

export function getPredictionOverStatus(match, latestBall, innings, overNumber) {
  if (!match) return 'unknown'
  if (match.status === 'completed') return 'locked'
  if (!['live', 'upcoming'].includes(match.status)) return 'unknown'

  const currentInnings = match.currentInnings || 1
  if (innings < currentInnings) return 'locked'
  if (innings > currentInnings) return 'open'

  const currentOver = getCurrentOver(match)
  if (overNumber < currentOver) return 'locked'
  if (overNumber > currentOver) return 'open'

  if (latestBall) {
    const sameCycle = !Number.isSafeInteger(latestBall.cycleNumber) ||
      latestBall.cycleNumber === getCurrentCycleNumber(match, latestBall)
    return sameCycle &&
      latestBall.innings === innings &&
      latestBall.overNumber === overNumber
      ? 'locked'
      : 'open'
  }

  if ((match.legalBalls || 0) % 6 > 0) return 'locked'
  return (match.lastBallSeq || 0) === 0 ? 'open' : 'unknown'
}

export function getMatchName(match) {
  return (match?.teams || [])
    .map((team) => team.name || team.shortName)
    .filter(Boolean)
    .join(' vs ') || 'Match details unavailable'
}

export function getInningsLabel(innings) {
  const ordinal = { 1: '1st', 2: '2nd' }[innings]
  return ordinal ? `${ordinal} Innings` : `Innings ${innings ?? '—'}`
}

export function getPredictionStatusLabel(status) {
  return {
    pending: 'Result pending',
    locked: 'Locked',
    scored: 'Scored',
    unavailable: 'Result unavailable',
  }[status] || status || 'Unknown'
}
