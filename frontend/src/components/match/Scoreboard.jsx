import { useEffect, useRef, useState } from 'react'

function formatRunRate(runRate) {
  return typeof runRate === 'number' ? runRate.toFixed(2) : '—'
}

function ScoreStat({ label, value }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-3">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 font-semibold text-slate-900">{value ?? '—'}</dd>
    </div>
  )
}

function getInningsLabel(innings) {
  const ordinal = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }[innings]
  return ordinal ? `${ordinal} Innings` : `Innings ${innings ?? '—'}`
}

function aggregateInningsBalls(events = []) {
  const batters = new Map()
  const bowlers = new Map()

  for (const event of events) {
    const batterName = event.batter
    if (batterName) {
      const batter = batters.get(batterName) || { name: batterName, runs: 0, balls: 0, fours: 0, sixes: 0 }
      batter.runs += Number.isSafeInteger(event.batterRuns) ? event.batterRuns : 0
      if (!['wide', 'no-ball'].includes(event.deliveryType)) batter.balls += 1
      if (event.batterRuns === 4) batter.fours += 1
      if (event.batterRuns === 6) batter.sixes += 1
      batters.set(batterName, batter)
    }

    const bowlerName = event.bowler
    if (bowlerName) {
      const bowler = bowlers.get(bowlerName) || { name: bowlerName, runs: 0, wickets: 0, balls: 0 }
      const extras = event.extras && typeof event.extras === 'object' ? event.extras : {}
      bowler.runs += Number.isSafeInteger(event.totalRuns) ? event.totalRuns : 0
      if (!['wide', 'no-ball'].includes(event.deliveryType)) bowler.balls += 1
      if (event.wicket?.isWicket) bowler.wickets += 1
      void extras
      bowlers.set(bowlerName, bowler)
    }
  }

  return {
    batters: [...batters.values()].sort((left, right) => right.runs - left.runs),
    bowlers: [...bowlers.values()].sort((left, right) => left.name.localeCompare(right.name)),
  }
}

export default function Scoreboard({
  score,
  latestBall,
  balls = [],
  selectedInnings,
  onSelectInnings,
}) {
  const lastSequenceRef = useRef(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')
  const isLive = score?.status?.toLowerCase() === 'live'
  const teams = score?.teams || []
  const battingTeamIndex = score?.currentInnings && teams.length > 0
    ? (score.currentInnings - 1) % teams.length
    : 0
  const battingTeam = teams[battingTeamIndex]
  const inningsScores = score?.inningsScores || []
  const completedInnings = inningsScores
    .filter((innings) => Number.isInteger(innings.innings))
    .sort((left, right) => left.innings - right.innings)
  const availableInnings = [...completedInnings]
  if (
    score?.status === 'live' &&
    Number.isInteger(score.currentInnings) &&
    !availableInnings.some((innings) => innings.innings === score.currentInnings)
  ) {
    availableInnings.push({
      innings: score.currentInnings,
      battingTeamIndex: (score.currentInnings - 1) % teams.length,
      runs: score.currentScore ?? 0,
      wickets: score.wickets ?? 0,
      legalBalls: score.legalBalls ?? 0,
      overs: score.overs ?? 0,
    })
  }
  const activeInnings = Number.isInteger(score?.currentInnings)
    ? (score.status === 'live'
      ? score.currentInnings
      : (selectedInnings != null ? selectedInnings : score.currentInnings))
    : (selectedInnings != null
      ? selectedInnings
      : availableInnings.at(-1)?.innings)
  const storedActiveSummary = availableInnings.find((innings) => innings.innings === activeInnings)
  const activeSummary = score?.status === 'live' && activeInnings === score.currentInnings
    ? {
        ...storedActiveSummary,
        innings: score.currentInnings,
        battingTeamIndex: (score.currentInnings - 1) % teams.length,
        runs: score.currentScore ?? 0,
        wickets: score.wickets ?? 0,
        legalBalls: score.legalBalls ?? 0,
        overs: score.overs ?? 0,
      }
    : storedActiveSummary
  const activeTeam = teams[activeSummary?.battingTeamIndex ?? battingTeamIndex]
  const activeBalls = balls.filter((ball) => ball.innings === activeInnings)
  const inningsDetails = aggregateInningsBalls(activeBalls)

  useEffect(() => {
    if (!Number.isSafeInteger(latestBall?.seq)) return
    if (lastSequenceRef.current === null) {
      lastSequenceRef.current = latestBall.seq
      return
    }
    if (latestBall.seq <= lastSequenceRef.current) return
    lastSequenceRef.current = latestBall.seq

    const wicket = latestBall.wicket?.isWicket
    const boundary = latestBall.batterRuns === 4 || latestBall.batterRuns === 6
    const overCompleted = latestBall.legalBallNumber === 6 &&
      !['wide', 'no-ball'].includes(latestBall.deliveryType)
    if (!wicket && !boundary && !overCompleted) return

    const event = wicket
      ? `Wicket: ${latestBall.wicket.playerOut || latestBall.batter || 'batter'} out.`
      : boundary
        ? `${latestBall.batterRuns} runs from ${latestBall.batter || 'the batter'}.`
        : `Over ${latestBall.overNumber} completed.`
    setLiveAnnouncement(
      `${event} Score ${score?.currentScore ?? 'unavailable'} for ${score?.wickets ?? 'unavailable'} wickets.`
    )
  }, [latestBall, score?.currentScore, score?.wickets])

  return (
    <section
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-labelledby="scoreboard-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#2563EB]">
            Match overview
          </p>
          <h2
            id="scoreboard-heading"
            className="mt-1 text-lg font-bold text-slate-900"
          >
            Scoreboard
          </h2>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
            isLive
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {isLive && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
          {score?.status || 'Score unavailable'}
        </span>
      </div>

      {score ? (
        <div>
          {availableInnings.length > 0 && (
            <div
              className="flex gap-2 overflow-x-auto border-b border-slate-100 px-5 py-3 sm:px-6"
              role="tablist"
              aria-label="Innings scorecards"
            >
              {availableInnings.map((innings) => {
                const team = teams[innings.battingTeamIndex]
                const isActive = innings.innings === activeInnings
                return (
                  <button
                    key={innings.providerInningsId || innings.innings}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onSelectInnings?.(innings.innings)}
                    className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      isActive
                        ? 'bg-[#0B1B3A] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {team?.name || 'Team unavailable'} - {getInningsLabel(innings.innings)}
                  </button>
                )
              })}
            </div>
          )}
          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {liveAnnouncement}
            </p>
            <div>
            <p className="text-sm font-medium text-slate-500">
              {activeTeam?.name || battingTeam?.name || 'Batting team unavailable'}
            </p>
            <p className="mt-2 flex items-baseline gap-2 text-4xl font-bold tracking-tight text-[#0B1B3A]">
              {activeSummary?.runs ?? score.currentScore ?? '—'}
              <span className="text-2xl font-semibold text-slate-500">
                / {activeSummary?.wickets ?? score.wickets ?? '—'}
              </span>
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Overs <span className="font-semibold text-[#172033]">{activeSummary?.overs ?? score.overs ?? '—'}</span>
            </p>
            {activeInnings === score.currentInnings && (
              <p className="mt-2 text-xs text-slate-500">
                {score.currentBowler ? `Bowling: ${score.currentBowler}` : 'Current bowler unavailable'}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {teams.map((team, index) => (
                <span
                  key={team.shortName || team.name || index}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    index === battingTeamIndex
                      ? 'bg-[#0B1B3A] text-white'
                      : 'bg-[#F8FAFC] text-[#172033]'
                  }`}
                >
                  {team.shortName || team.name || `Team ${index + 1}`}
                </span>
              ))}
            </div>
          </div>

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <ScoreStat label="Current run rate" value={formatRunRate(score.currentRunRate)} />
              <ScoreStat
                label="Current innings"
                value={getInningsLabel(activeInnings)}
              />
              <ScoreStat label="Legal balls" value={activeSummary?.legalBalls ?? score.legalBalls} />
              {score.currentTarget != null && <ScoreStat label="Target" value={score.currentTarget} />}
              {score.status === 'live' && score.currentInnings === 2 &&
                score.currentTarget != null && (
                  <ScoreStat
                    label="Required run rate"
                    value={(score.oversPerInnings && score.overs != null)
                      ? (() => {
                          const ballsRemaining = Math.max(
                            0,
                            (score.oversPerInnings * 6) - (score.legalBalls || 0)
                          )
                          const runsRemaining = Math.max(
                            0,
                            score.currentTarget - (score.currentScore || 0)
                          )
                          return ballsRemaining > 0
                            ? ((runsRemaining * 6) / ballsRemaining).toFixed(2)
                            : '—'
                        })()
                      : '—'}
                  />
                )}
              {activeSummary?.extras?.total != null && (
                <ScoreStat label="Extras" value={activeSummary.extras.total} />
              )}
            </dl>
            {completedInnings.length > 0 && (
              <div className="lg:col-span-2">
                {inningsDetails.batters.length > 0 || inningsDetails.bowlers.length > 0 ? (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Batting - {activeTeam?.name || 'Team unavailable'}
                      </p>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="text-slate-500">
                            <tr>
                              <th className="py-2">Batter</th>
                              <th className="py-2">R</th>
                              <th className="py-2">B</th>
                              <th className="py-2">4s</th>
                              <th className="py-2">6s</th>
                              <th className="py-2">SR</th>
                            </tr>
                          </thead>
                          <tbody className="text-slate-800">
                            {inningsDetails.batters.map((batter) => (
                              <tr key={batter.name} className="border-t border-slate-100">
                                <td className="py-2 pr-2 font-medium">{batter.name}</td>
                                <td className="py-2">{batter.runs}</td>
                                <td className="py-2">{batter.balls}</td>
                                <td className="py-2">{batter.fours}</td>
                                <td className="py-2">{batter.sixes}</td>
                                <td className="py-2">
                                  {batter.balls > 0 ? ((batter.runs * 100) / batter.balls).toFixed(1) : '0.0'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Bowling
                      </p>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="text-slate-500">
                            <tr>
                              <th className="py-2">Bowler</th>
                              <th className="py-2">O</th>
                              <th className="py-2">R</th>
                              <th className="py-2">W</th>
                            </tr>
                          </thead>
                          <tbody className="text-slate-800">
                            {inningsDetails.bowlers.map((bowler) => (
                              <tr key={bowler.name} className="border-t border-slate-100">
                                <td className="py-2 pr-2 font-medium">{bowler.name}</td>
                                <td className="py-2">{Math.floor(bowler.balls / 6)}.{bowler.balls % 6}</td>
                                <td className="py-2">{bowler.runs}</td>
                                <td className="py-2">{bowler.wickets}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">
                    Batting and bowling scorecard data is unavailable for this innings.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-slate-500 sm:px-6">
          Score data will appear here when a match feed is available.
        </p>
      )}
    </section>
  )
}
