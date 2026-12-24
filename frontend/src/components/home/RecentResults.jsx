import { Link } from 'react-router-dom'
import { formatMatchDate } from '../../utils/matchDate.js'

export default function RecentResults({ results = [], isLoading = false, error = '' }) {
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

      {isLoading ? (
        <p className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-600" role="status">
          Loading recent results…
        </p>
      ) : error ? (
        <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Recent results are unavailable while the match service is offline.
        </p>
      ) : results.length > 0 ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {results.map((result, index) => {
            const teams = result.teams || []
            const matchPath = result.matchId
              ? `/matches/${encodeURIComponent(result.matchId)}`
              : '/'
            const date = result.startingAt || result.date
            const formattedDate = formatMatchDate(date)
            const scoresByTeam = (result.inningsScores || []).reduce((scores, innings) => {
              scores[innings.battingTeamIndex] = {
                runs: innings.runs,
                wickets: innings.wickets,
                overs: innings.overs,
              }
              return scores
            }, {})

            return (
              <article
                key={result.id || index}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {formattedDate} · Completed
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
                        {scoresByTeam[teamIndex]
                          ? `${scoresByTeam[teamIndex].runs}/${scoresByTeam[teamIndex].wickets} (${scoresByTeam[teamIndex].overs} ov)`
                          : '—'}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-sm font-semibold text-slate-700">
                  {result.result || 'Match completed'}
                </p>
                {result.winner && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    Winner: {result.winner}
                  </p>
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
