import { Link } from 'react-router-dom'
import useLiveMatch from '../../hooks/useLiveMatch.js'
import {
  getCurrentOver,
  getInningsLabel,
  getMatchName,
  getPredictionOverStatus,
} from '../../utils/predictions.js'

export default function PredictionMatchCard({ entry }) {
  const { match, latestBall, connectionStatus } = useLiveMatch(
    entry.match,
    entry.latestBall
  )

  if (!match) return null

  const currentInnings = match.currentInnings || 1
  const currentOver = getCurrentOver(match)
  const predictionStatus = getPredictionOverStatus(
    match,
    latestBall,
    currentInnings,
    currentOver
  )
  const statusLabel = predictionStatus === 'unknown'
    ? 'Checking'
    : predictionStatus === 'locked'
      ? 'Locked'
      : 'Open'
  const statusStyle = predictionStatus === 'open'
    ? 'bg-emerald-50 text-emerald-800'
    : predictionStatus === 'locked'
      ? 'bg-amber-50 text-amber-800'
      : 'bg-slate-100 text-slate-600'
  const matchId = encodeURIComponent(match.matchId)
  const destination = `/predictions/${matchId}`

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-200 hover:shadow-md sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          {match.status} {match.matchId === 'demo' ? '· Demo' : ''}
        </span>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusStyle}`}>
          Predictions {statusLabel}
        </span>
      </div>

      <h2 className="mt-5 text-lg font-bold tracking-tight text-slate-950">
        {getMatchName(match)}
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Current innings</p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {getInningsLabel(currentInnings)}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Current over</p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            Over {currentOver} · {(match.legalBalls || 0) % 6}/6 legal
          </p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] px-4 py-3">
        <div>
          <p className="text-sm font-bold text-[#0B1B3A]">
            {match.currentScore ?? '—'}/{match.wickets ?? '—'}
            <span className="ml-2 text-xs font-medium text-slate-500">
              {match.overs ?? '—'} overs
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Run rate {typeof match.currentRunRate === 'number'
              ? match.currentRunRate.toFixed(2)
              : '—'}
          </p>
        </div>
        <span className="text-right text-[11px] font-medium capitalize text-slate-500">
          Feed {connectionStatus}
        </span>
      </div>

      {entry.ballError && predictionStatus === 'unknown' && (
        <p className="mt-3 text-xs text-amber-800" role="status">
          Current-over status could not be confirmed yet.
        </p>
      )}

      <Link
        to={destination}
        className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      >
        Open prediction interface
      </Link>
    </article>
  )
}
