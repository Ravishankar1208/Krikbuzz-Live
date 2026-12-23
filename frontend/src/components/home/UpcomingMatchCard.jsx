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

export default function UpcomingMatchCard({ match }) {
  if (!match) {
    return null
  }

  const teams = match.teams || []
  const matchPath = `/matches/${match.matchId || match.id || 'demo'}`

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
          {match.status || 'Schedule pending'}
        </span>
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
          Upcoming
        </span>
      </div>

      <div className="mt-5 space-y-3">
        {teams.length > 0 ? (
          teams.map((team, index) => (
            <div
              key={team.id || team.name || index}
              className="flex items-center gap-3"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
                {getInitials(team.name)}
              </span>
              <span className="font-semibold text-slate-900">
                {team.name || 'Team details unavailable'}
              </span>
            </div>
          ))
        ) : (
          <p className="text-sm text-slate-500">
            Team details will appear when available.
          </p>
        )}
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-600">
        <p>{match.date || 'Date to be confirmed'}</p>
        <p className="mt-1">{match.time || 'Time to be confirmed'}</p>
      </div>

      <Link
        to={matchPath}
        className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900"
      >
        Match details <span aria-hidden="true">→</span>
      </Link>
    </article>
  )
}
