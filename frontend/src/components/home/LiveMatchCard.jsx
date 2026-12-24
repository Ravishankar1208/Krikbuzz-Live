import { Link } from 'react-router-dom'

function getInitials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || '—'
}

export default function LiveMatchCard({ match }) {
  if (!match) {
    return null
  }

  const teams = match.teams || []
  const matchPath = match.matchId
    ? `/matches/${encodeURIComponent(match.matchId)}`
    : '/'
  const runRate = typeof match.currentRunRate === 'number'
    ? match.currentRunRate.toFixed(2)
    : '0.00'

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          {match.status || 'Live'}
        </span>
        {match.status && (
          <span className="text-sm text-slate-500">{match.status}</span>
        )}
      </div>
      {(match.tournament || match.seriesName || match.format) && (
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {[match.tournament || match.seriesName, match.format].filter(Boolean).join(' · ')}
        </p>
      )}

      <div className="mt-4 divide-y divide-slate-100">
        {teams.length > 0 ? (
          teams.map((team, index) => (
            <div
              key={team.id || team.name || index}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 items-center gap-3">
                {team.logo ? (
                  <img
                    src={team.logo}
                    alt={team.name ? `${team.name} logo` : ''}
                    className="h-10 w-10 rounded-full object-contain"
                  />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
                    {getInitials(team.name)}
                  </span>
                )}
                <span className="truncate font-semibold text-slate-900">
                  {team.name || 'Team details unavailable'}
                </span>
              </div>
            </div>
          ))
        ) : (
          <p className="py-3 text-sm text-slate-500">
            Team details will appear when available.
          </p>
        )}
      </div>

      <div className="mt-4 rounded-xl bg-[#F8FAFC] px-4 py-3">
        <p className="text-2xl font-bold tracking-tight text-[#0B1B3A]">
          {match.currentScore ?? 0}/{match.wickets ?? 0}
          <span className="ml-2 text-sm font-medium text-slate-500">
            ({match.overs ?? 0} overs)
          </span>
        </p>
        <p className="mt-1 text-xs text-slate-600">
          Innings {match.currentInnings ?? '—'} · Run rate {runRate}
        </p>
      </div>

      <Link
        to={matchPath}
        className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
      >
        View Match
      </Link>
    </article>
  )
}
