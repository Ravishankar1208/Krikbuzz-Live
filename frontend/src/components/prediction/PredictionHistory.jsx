import {
  getInningsLabel,
  getPredictionOverStatus,
  getPredictionStatusLabel,
} from '../../utils/predictions.js'

export default function PredictionHistory({
  predictions = [],
  currentCycleNumber,
  match,
  latestBall,
}) {
  const orderedPredictions = [...predictions].sort((left, right) => (
    (right.cycleNumber || 1) - (left.cycleNumber || 1) ||
    left.innings - right.innings ||
    left.overNumber - right.overNumber
  ))

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-labelledby="prediction-history-heading"
    >
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
          Your match record
        </p>
        <h2 id="prediction-history-heading" className="mt-1 text-lg font-bold text-slate-950">
          Previous predictions
        </h2>
      </div>

      {orderedPredictions.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {orderedPredictions.map((prediction) => {
            const isCurrentCycle = prediction.cycleNumber === currentCycleNumber
            const overStatus = isCurrentCycle
              ? getPredictionOverStatus(
                  match,
                  latestBall,
                  prediction.innings,
                  prediction.overNumber
                )
              : 'open'
            const status = prediction.status === 'pending' && overStatus === 'locked'
              ? 'locked'
              : prediction.status
            return (
              <li
                key={`${prediction.cycleNumber}-${prediction.innings}-${prediction.overNumber}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {getInningsLabel(prediction.innings)} · Over {prediction.overNumber}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Cycle {prediction.cycleNumber || 1} · Picked {prediction.predictedBucket}
                    {prediction.status === 'scored' && prediction.actualRuns != null &&
                      ` · Actual ${prediction.actualRuns} runs`}
                    {prediction.status === 'unavailable' && prediction.actualRuns != null &&
                      ` · ${prediction.actualRuns} partial runs (not scored)`}
                  </p>
                  {prediction.status === 'unavailable' && (
                    <p className="mt-1 text-xs text-slate-500">
                      {prediction.resultReason === 'match-ended'
                        ? 'The match ended before this over was completed.'
                        : 'The innings ended before this over was completed.'}
                      {' '}No points awarded.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                    status === 'scored'
                      ? 'bg-emerald-50 text-emerald-800'
                      : status === 'locked'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                  }`}>
                    {getPredictionStatusLabel(status)}
                  </span>
                  {status === 'scored' && (
                    <span className="text-sm font-bold text-[#0B1B3A]">
                      {prediction.points} pts
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-slate-500 sm:px-6">
          Your submitted predictions and results will appear here.
        </p>
      )}
    </section>
  )
}
