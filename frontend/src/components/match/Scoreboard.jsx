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

export default function Scoreboard({ score }) {
  const isLive = score?.status?.toLowerCase() === 'live'
  const teams = score?.teams || []
  const battingTeamIndex = score?.currentInnings && teams.length > 0
    ? (score.currentInnings - 1) % teams.length
    : 0
  const battingTeam = teams[battingTeamIndex]
  const inningsScores = score?.inningsScores || []
  const completedInnings = inningsScores
    .filter((innings) => (
      score?.status === 'completed' || innings.innings < (score?.currentInnings || 1)
    ))
    .sort((left, right) => left.innings - right.innings)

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
              ? 'bg-emerald-50 text-[#16A34A]'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {isLive && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
          {score?.status || 'Score unavailable'}
        </span>
      </div>

      {score ? (
        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <p className="text-sm font-medium text-slate-500">
              {battingTeam?.name || 'Batting team unavailable'}
            </p>
            <p className="mt-2 flex items-baseline gap-2 text-4xl font-bold tracking-tight text-[#0B1B3A]">
              {score.currentScore ?? '—'}
              <span className="text-2xl font-semibold text-slate-500">
                / {score.wickets ?? '—'}
              </span>
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Overs <span className="font-semibold text-[#172033]">{score.overs ?? '—'}</span>
            </p>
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
              value={getInningsLabel(score.currentInnings)}
            />
            <ScoreStat label="Legal balls" value={score.legalBalls} />
            {score.currentTarget != null && <ScoreStat label="Target" value={score.currentTarget} />}
          </dl>
          {completedInnings.length > 0 && (
            <div className="lg:col-span-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Innings totals
              </p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {completedInnings.map((innings) => {
                  const team = teams[innings.battingTeamIndex]
                  return (
                    <li
                      key={innings.innings}
                      className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
                    >
                      {getInningsLabel(innings.innings)} · {team?.name || 'Team unavailable'}{' '}
                      {innings.runs}/{innings.wickets} · {innings.overs} overs
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-slate-500 sm:px-6">
          Score data will appear here when a match feed is available.
        </p>
      )}
    </section>
  )
}
