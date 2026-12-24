import { formatMatchDateTime } from '../../utils/matchDate.js'

function getPlayerName(player) {
  if (!player) {
    return 'Not available'
  }

  return typeof player === 'string' ? player : player.name || 'Not available'
}

function InfoItem({ label, value }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold text-slate-900">
        {value || 'Not available'}
      </dd>
    </div>
  )
}

export default function MatchInfo({ match }) {
  const teams = match?.teams || []

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      aria-labelledby="match-info-heading"
    >
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
          Match details
        </p>
        <h2
          id="match-info-heading"
          className="mt-1 text-lg font-bold text-slate-900"
        >
          Match information
        </h2>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">Teams and venue</h3>
          {teams.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {teams.map((team, index) => (
                <li
                  key={team.id || team.name || index}
                  className="rounded-xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-900"
                >
                  {team.name || 'Team details unavailable'}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">
              Team information is not available yet.
            </p>
          )}
          <dl className="mt-3">
            <InfoItem label="Venue" value={match?.venue} />
          </dl>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-700">Match status and players</h3>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            <InfoItem label="Match status" value={match?.status} />
            <InfoItem label="Series" value={match?.tournament || match?.seriesName} />
            <InfoItem label="Format" value={match?.format} />
            <InfoItem
              label={match?.status === 'completed' ? 'Completed' : 'Scheduled'}
              value={formatMatchDateTime(match?.startingAt)}
            />
            <InfoItem label="Current batsman" value={getPlayerName(match?.currentBatsman)} />
            <InfoItem label="Non-striker" value={getPlayerName(match?.nonStriker)} />
            <InfoItem label="Current bowler" value={getPlayerName(match?.currentBowler)} />
          </dl>
        </div>
      </div>
    </section>
  )
}
