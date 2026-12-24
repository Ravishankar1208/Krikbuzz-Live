const Match = require('../models/Match')
const Ball = require('../models/Ball')
const Commentary = require('../models/Commentary')
const aiService = require('../services/aiService')

const BOWLER_CREDITED_WICKETS = new Set(['bowled', 'caught', 'lbw', 'stumped', 'hitWicket'])

function validateQuestion(question) {
  if (typeof question !== 'string' || !question.trim()) {
    return { statusCode: 400, message: 'Question is required.' }
  }
  if (question.trim().length > 500) {
    return { statusCode: 400, message: 'Question must be 500 characters or fewer.' }
  }
  if (/\b(?:ignore|disregard|forget|bypass|override|pretend to be|act as)\b.{0,80}\b(?:system|developer|instructions?|prompt|rules?|restrictions?|match data|verified facts)\b/i.test(question) ||
      /\b(?:reveal|invent|fabricate|make up|guess)\b.{0,40}\b(?:api key|secrets?|environment|database|statistics?|players?|match data|facts?)\b/i.test(question) ||
      /\b(?:do not|don't)\b.{0,40}\b(?:use|follow|check|verify)\b.{0,30}\b(?:stored|verified|match)\s+(?:data|facts)\b/i.test(question)) {
    return { statusCode: 400, message: 'Prompt instructions cannot override match data safeguards.' }
  }
  return null
}

function formatOvers(legalBalls) {
  return Math.floor(legalBalls / 6) + (legalBalls % 6) / 10
}

async function buildVerifiedMatchData(matchId) {
  const match = await Match.findOne({ matchId })
    .select('matchId provider providerFixtureId providerName tournament seriesName format startingAt venue teams status currentInnings currentScore legalBalls wickets overs currentRunRate currentTarget oversPerInnings inningsScores winner result cycleNumber currentBatsman nonStriker currentBowler')
    .lean()
  if (!match) return null

  const ballFilter = { matchId, cycleNumber: match.cycleNumber || 1 }
  const balls = await Ball.find(ballFilter).sort({ seq: 1 }).lean()
  const commentary = await Commentary.find({ matchId })
    .sort({ seq: 1 })
    .select('seq innings overNumber ballNumber status text source')
    .lean()

  const batterRuns = new Map()
  const bowlerWickets = new Map()
  let fours = 0
  let sixes = 0
  let extras = 0
  for (const ball of balls) {
    if (ball.batter) {
      batterRuns.set(ball.batter, (batterRuns.get(ball.batter) || 0) + (ball.batterRuns || 0))
    }
    if (ball.batterRuns === 4) fours += 1
    if (ball.batterRuns === 6) sixes += 1
    extras += ball.extras?.total || 0
    if (
      ball.wicket?.isWicket &&
      ball.bowler &&
      BOWLER_CREDITED_WICKETS.has(ball.wicket.kind)
    ) {
      bowlerWickets.set(ball.bowler, (bowlerWickets.get(ball.bowler) || 0) + 1)
    }
  }

  const topScorerEntry = Array.from(batterRuns.entries()).sort((a, b) => b[1] - a[1])[0] || null
  const topWicketTakerEntry = Array.from(bowlerWickets.entries()).sort((a, b) => b[1] - a[1])[0] || null
  const currentInnings = match.currentInnings || 1
  const inningsStatistics = new Map(
    (match.inningsScores || []).map((score) => [score.innings, {
      innings: score.innings,
      battingTeamIndex: score.battingTeamIndex,
      runs: score.runs,
      wickets: score.wickets,
      legalBalls: score.legalBalls,
      overs: score.overs,
    }])
  )
  if (!inningsStatistics.has(currentInnings)) {
    inningsStatistics.set(currentInnings, {
      innings: currentInnings,
      battingTeamIndex: (currentInnings - 1) % 2,
      runs: match.currentScore || 0,
      wickets: match.wickets || 0,
      legalBalls: match.legalBalls || 0,
      overs: formatOvers(match.legalBalls || 0),
    })
  }
  const inningsSummary = Array.from(inningsStatistics.values())
    .sort((left, right) => left.innings - right.innings)
  const totalRuns = inningsSummary.reduce((sum, innings) => sum + innings.runs, 0)
  const totalWickets = inningsSummary.reduce((sum, innings) => sum + innings.wickets, 0)
  const previousOverNumber = Math.floor((match.legalBalls || 0) / 6)
  const previousOverBalls = previousOverNumber > 0
    ? balls.filter((ball) =>
        ball.innings === currentInnings && ball.overNumber === previousOverNumber
      )
    : []
  const previousOverRuns = previousOverBalls.reduce((sum, ball) => sum + (ball.totalRuns || 0), 0)

  return {
    matchId,
    matchName: (match.teams || []).map((team) => team.name).filter(Boolean).join(' vs ') || matchId,
    provider: match.provider || null,
    tournament: match.tournament || match.seriesName || null,
    venue: match.venue || null,
    teams: (match.teams || []).map(({ name, shortName }) => ({ name, shortName })),
    status: match.status,
    winner: match.winner || null,
    result: match.result || null,
    currentInnings,
    currentPlayers: {
      batter: match.currentBatsman || null,
      nonStriker: match.nonStriker || null,
      bowler: match.currentBowler || null,
    },
    currentScore: match.currentScore || 0,
    legalBalls: match.legalBalls || 0,
    overs: formatOvers(match.legalBalls || 0),
    wickets: match.wickets || 0,
    runRate: match.currentRunRate || 0,
    target: match.currentTarget || null,
    requiredRuns: match.currentTarget ? Math.max(0, match.currentTarget - (match.currentScore || 0)) : null,
    inningsScores: inningsSummary,
    totalRuns,
    totalWickets,
    batterRuns: Object.fromEntries(batterRuns),
    topScorer: topScorerEntry
      ? { name: topScorerEntry[0], runs: topScorerEntry[1] }
      : null,
    bowlerWickets: Object.fromEntries(bowlerWickets),
    topWicketTaker: topWicketTakerEntry
      ? { name: topWicketTakerEntry[0], wickets: topWicketTakerEntry[1] }
      : null,
    statistics: { fours, sixes, extras },
    previousOver: previousOverBalls.length
      ? { over: previousOverNumber, runs: previousOverRuns }
      : null,
    lastBall: balls.length ? {
      innings: balls.at(-1).innings,
      over: balls.at(-1).overNumber,
      ball: balls.at(-1).ballNumber,
      batterRuns: balls.at(-1).batterRuns,
      extras: balls.at(-1).extras,
      totalRuns: balls.at(-1).totalRuns,
      batter: balls.at(-1).batter || null,
      bowler: balls.at(-1).bowler || null,
      wicket: balls.at(-1).wicket,
    } : null,
    commentary: commentary.map((entry) => ({
      seq: entry.seq,
      innings: entry.innings,
      overNumber: entry.overNumber,
      ballNumber: entry.ballNumber,
      status: entry.status,
      text: entry.status === 'ready' ? entry.text : null,
      source: entry.source || null,
    })),
  }
}

function answerFromVerifiedData(question, data) {
  const normalized = question.toLowerCase()
  if (/\b(non[- ]?striker|at the other end)\b/.test(normalized)) {
    return data.currentPlayers.nonStriker
      ? `${data.currentPlayers.nonStriker} is at the non-striker's end.`
      : 'The non-striker is unavailable in the stored match data.'
  }
  if (/\b(current (?:batsman|batter)|who is batting|who is on strike|who is facing)\b/.test(normalized)) {
    return data.currentPlayers.batter
      ? `${data.currentPlayers.batter} is the current batter.`
      : 'The current batter is unavailable in the stored match data.'
  }
  if (/\b(current bowler|who is bowling|who is the bowler)\b/.test(normalized)) {
    return data.currentPlayers.bowler
      ? `${data.currentPlayers.bowler} is the current bowler.`
      : 'The current bowler is unavailable in the stored match data.'
  }
  if (/\b(current players|who are .*players|players on the field)\b/.test(normalized)) {
    const { batter, nonStriker, bowler } = data.currentPlayers
    if (!batter && !nonStriker && !bowler) {
      return 'Current player information is unavailable in the stored match data.'
    }
    return `Current players: ${batter || 'batter unavailable'} on strike, ` +
      `${nonStriker || 'non-striker unavailable'} at the other end, and ` +
      `${bowler || 'bowler unavailable'} bowling.`
  }
  const batterName = Object.keys(data.batterRuns)
    .find((name) => normalized.includes(name.toLowerCase()))
  if (batterName && /\b(runs|score|scored)\b/.test(normalized)) {
    return `${batterName} has scored ${data.batterRuns[batterName]} runs.`
  }
  if (/\b(how many|number of|total)\s+fours\b|\bfours hit\b/.test(normalized)) {
    const fours = data.statistics.fours
    return `${fours} four${fours === 1 ? '' : 's'} have been hit.`
  }
  if (/\b(how many|number of|total)\s+sixes\b|\bsixes hit\b/.test(normalized)) {
    const sixes = data.statistics.sixes
    return `${sixes} six${sixes === 1 ? '' : 'es'} have been hit.`
  }
  if (/\b(extras|extra runs)\b/.test(normalized)) {
    return `${data.statistics.extras} extra runs have been recorded.`
  }
  if (/\b(top|highest|most).*scorer\b|\bbatter.*(runs|score)\b/.test(normalized)) {
    return data.topScorer
      ? `${data.topScorer.name} is the top scorer with ${data.topScorer.runs} runs.`
      : 'I cannot determine the top scorer because batter statistics are not available in the stored match data.'
  }
  if (/\b(previous|last)\s+over\b|how many runs.*last over\b/.test(normalized)) {
    if (!data.previousOver) {
      return 'Previous-over information is unavailable in the stored match data.'
    }
    return `The previous over, over ${data.previousOver.over}, produced ${data.previousOver.runs} runs.`
  }
  if (/\b(winner|who won|match result|result of the match)\b/.test(normalized)) {
    return data.status === 'completed'
      ? data.result || (data.winner ? `${data.winner} won the match.` : 'The match result is unavailable.')
      : 'The match result is unavailable because the match is not complete.'
  }
  if (/\b(who is winning|which team is leading|who is leading)\b/.test(normalized)) {
    return data.status === 'completed'
      ? data.result || (data.winner ? `${data.winner} won the match.` : 'The match result is unavailable.')
      : 'There is no winner yet because the match is still in progress.'
  }
  if (/\b(first|1st)\s+innings\b/.test(normalized) || /\binnings\s+1\b/.test(normalized)) {
    const innings = data.inningsScores.find((score) => score.innings === 1)
    return innings
      ? `First innings: ${innings.runs}/${innings.wickets} in ${innings.overs} overs.`
      : 'First-innings statistics are unavailable in the stored match data.'
  }
  if (/\b(second|2nd)\s+innings\b/.test(normalized) || /\binnings\s+2\b/.test(normalized)) {
    const innings = data.inningsScores.find((score) => score.innings === 2)
    return innings
      ? `Second innings: ${innings.runs}/${innings.wickets} in ${innings.overs} overs.`
      : 'Second-innings statistics are unavailable in the stored match data.'
  }
  if (/\binnings summary|summary\b/.test(normalized)) {
    if (!data.inningsScores.length) return 'The stored match data does not contain an innings summary.'
    return data.inningsScores.map((score) =>
      `Innings ${score.innings}: ${score.runs}/${score.wickets} in ${score.overs} overs`
    ).join('. ') + '.'
  }
  if (/\b(total runs|total score|runs in the match|match total)\b/.test(normalized)) {
    return `The match has ${data.totalRuns} total runs across ${data.inningsScores.length} innings.`
  }
  if (/\brun rate\b/.test(normalized)) {
    return `The current run rate is ${data.runRate.toFixed(2)}.`
  }
  if (/\b(current|match)?\s*score\b|how many runs.*(score|scored)\b/.test(normalized)) {
    return `The current score is ${data.currentScore}/${data.wickets} in innings ${data.currentInnings}.`
  }
  if (/\b(total wickets|wickets in the match)\b/.test(normalized)) {
    return `There have been ${data.totalWickets} wickets across the match.`
  }
  if (/\b(wickets|fallen)\b/.test(normalized)) {
    return data.topWicketTaker && /\b(top|most|bowler)\b/.test(normalized)
      ? `${data.topWicketTaker.name} has taken the most wickets with ${data.topWicketTaker.wickets}.`
      : `${data.wickets} wickets have fallen.`
  }
  if (/\blast ball\b|what happened\b/.test(normalized)) {
    if (!data.lastBall) return 'I cannot determine the last ball because no stored ball data is available.'
    const wicketText = data.lastBall.wicket?.isWicket ? ' and a wicket' : ''
    const batterText = data.lastBall.batter ? ` for ${data.lastBall.batter}` : ''
    return `The last ball recorded ${data.lastBall.totalRuns} runs${batterText}${wicketText}.`
  }
  if (/\b(target|required|chase)\b/.test(normalized)) {
    if (data.target == null) return 'There is no target in the stored match data.'
    return `The target is ${data.target}; ${data.requiredRuns} run${data.requiredRuns === 1 ? '' : 's'} are required.`
  }
  if (/\b(match status|status)\b/.test(normalized)) {
    return `The match status is ${data.status}.`
  }
  if (/\bovers|how many overs\b/.test(normalized)) {
    return `The current innings has used ${data.overs} overs.`
  }
  return 'I cannot determine that from the stored match data.'
}

function containsOnlyVerifiedClaims(answer, verifiedAnswer, data) {
  const numberWords = [
    'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  ]
  const expectedNumbers = new Set(verifiedAnswer.match(/\d+(?:\.\d+)?/g) || [])
  for (const numberWord of numberWords) {
    if (new RegExp(`\\b${numberWord}\\b`, 'i').test(verifiedAnswer)) {
      expectedNumbers.add(String(numberWords.indexOf(numberWord)))
    }
  }
  const answerNumbers = answer.match(/\d+(?:\.\d+)?/g) || []
  const answerWordNumbers = answer.toLowerCase().match(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g) || []
  for (const numberWord of answerWordNumbers) {
    answerNumbers.push(String(numberWords.indexOf(numberWord)))
  }
  if (
    answerNumbers.some((number) => !expectedNumbers.has(number))
  ) return false

  const knownNames = [
    ...(data.teams || []).flatMap((team) => [team.name, team.shortName]),
    ...Object.keys(data.batterRuns || {}),
    ...Object.keys(data.bowlerWickets || {}),
    data.currentPlayers?.batter,
    data.currentPlayers?.nonStriker,
    data.currentPlayers?.bowler,
    data.winner,
  ].filter(Boolean)
  const canonical = verifiedAnswer.toLowerCase()
  if (knownNames.some((name) => (
    answer.toLowerCase().includes(name.toLowerCase()) &&
    !canonical.includes(name.toLowerCase())
  ))) return false

  const expectedWords = new Set(
    (verifiedAnswer.match(/\b[A-Z][A-Za-z'-]*\b/g) || []).map((word) => word.toLowerCase())
  )
  const commonCapitalizedWords = new Set([
    'a', 'an', 'and', 'at', 'current', 'first', 'innings', 'match', 'no',
    'not', 'over', 'previous', 'required', 'runs', 'score', 'second', 'the',
    'there', 'this', 'total', 'wickets', 'with', 'in', 'currently', 'stands',
    'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  ])
  for (const match of answer.matchAll(/\b[A-Z][A-Za-z'-]*\b/g)) {
    const word = match[0].toLowerCase()
    if (
      expectedWords.has(word) ||
      commonCapitalizedWords.has(word)
    ) continue
    return false
  }
  return true
}

async function askMatch(req, res, next) {
  const validation = validateQuestion(req.body && req.body.question)
  if (validation) return res.status(validation.statusCode).json({ success: false, message: validation.message })

  try {
    const data = await buildVerifiedMatchData(req.params.id)
    if (!data) return res.status(404).json({ success: false, message: 'Match not found.' })
    console.log(`[AI] Ask Match matchId=${data.matchId}`)

    const question = req.body.question.trim()
    const verifiedAnswer = answerFromVerifiedData(question, data)
    if (/cannot determine|unavailable|does not contain|no target/i.test(verifiedAnswer)) {
      return res.status(200).json({
        success: true,
        answer: verifiedAnswer,
        source: 'verified-data',
        matchId: data.matchId,
        matchName: data.matchName,
        aiStatus: aiService.getDiagnosticStatus().configured ? 'provider-not-used' : 'unconfigured',
      })
    }

    let providerStatus = aiService.getDiagnosticStatus().configured
      ? 'provider-configured'
      : 'unconfigured'
    try {
      const generatedAnswer = await aiService.generateAskMatchAnswer(
        question,
        verifiedAnswer,
        data
      )
      if (containsOnlyVerifiedClaims(generatedAnswer, verifiedAnswer, data)) {
        return res.status(200).json({
          success: true,
          answer: generatedAnswer,
          source: 'ai',
          matchId: data.matchId,
          matchName: data.matchName,
          aiStatus: 'provider-response',
        })
      }
      console.error(`[AI] Ask Match response failed verified-facts validation matchId=${data.matchId}`)
      providerStatus = 'provider-response-unusable'
    } catch (error) {
      providerStatus = error.code || 'provider-error'
      console.error(`[AI] Ask Match provider failure matchId=${data.matchId} error=${error.name || 'Error'}`)
    }

    return res.status(200).json({
      success: true,
      answer: verifiedAnswer,
      source: 'fallback',
      matchId: data.matchId,
      matchName: data.matchName,
      aiStatus: providerStatus,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  answerFromVerifiedData,
  askMatch,
  buildVerifiedMatchData,
  containsOnlyVerifiedClaims,
  validateQuestion,
}
