import { Link } from 'react-router-dom'

export default function RecentResults({ results = [] }) {
  return (
    <section className="mt-12" aria-labelledby="recent-results-heading">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
          Full time
        </p>
        <h2
          id="recent-results-heading"
          className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
        >
          Recent results
        </h2>
      </div>

      {results.length > 0 ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {results.map((result, index) => {
            const teams = result.teams || []
            const matchPath = `/matches/${result.matchId || result.id || 'demo'}`

            return (
              <article
                key={result.id || index}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {result.date || 'Date unavailable'}
                </p>
                <div className="mt-4 space-y-2">
                  {teams.map((team, teamIndex) => (
                    <div
                      key={team.id || team.name || teamIndex}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="font-medium text-slate-700">
                        {team.name || 'Team details unavailable'}
                      </span>
                      <span className="font-bold text-slate-900">
                        {team.score ?? '—'}
                      </span>
                    </div>
                  ))}
                </div>
                {result.summary && (
                  <p className="mt-4 text-sm text-slate-500">{result.summary}</p>
                )}
                <Link
                  to={matchPath}
                  className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900"
                >
                  Match details <span aria-hidden="true">→</span>
                </Link>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-9 text-center">
          <h3 className="text-base font-semibold text-slate-900">
            No recent results available
          </h3>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Completed match results will appear here when they are available.
          </p>
        </div>
      )}
    </section>
  )
}
