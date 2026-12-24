import {
  getPredictionStatusLabel,
  predictionBuckets,
} from '../../utils/predictions.js'

export default function PredictionResult({
  confirmation,
  selectedBucket,
  existingPrediction,
  targetStatus,
}) {
  const selectedLabel = predictionBuckets.find(
    (bucket) => bucket.value === selectedBucket
  )?.label

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      aria-labelledby="prediction-result-heading"
    >
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
        Your pick
      </p>
      <h2 id="prediction-result-heading" className="mt-1 text-lg font-bold text-slate-950">
        Prediction status
      </h2>

      {confirmation && (
        <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900" role="status">
          {confirmation}
        </p>
      )}

      {existingPrediction ? (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Selected bucket</p>
              <p className="mt-1 text-lg font-bold text-slate-950">
                {predictionBuckets.find(
                  (bucket) => bucket.value === existingPrediction.predictedBucket
                )?.label || existingPrediction.predictedBucket}
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${
              existingPrediction.status === 'scored'
                ? 'bg-emerald-100 text-emerald-800'
                : targetStatus === 'locked' || existingPrediction.status === 'locked'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-blue-100 text-blue-800'
            }`}>
              {targetStatus === 'locked' && existingPrediction.status === 'pending'
                ? 'Locked'
                : getPredictionStatusLabel(existingPrediction.status)}
            </span>
          </div>
          {existingPrediction.status === 'scored' && (
            <p className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-700">
              Actual total: <strong>{existingPrediction.actualRuns} runs</strong>
              <span className="ml-2 font-bold text-[#0B1B3A]">
                · {existingPrediction.points} points
              </span>
            </p>
          )}
          {existingPrediction.status === 'unavailable' && (
            <p className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-700">
              {existingPrediction.resultReason === 'match-ended'
                ? 'The match ended before this over was completed.'
                : 'The innings ended before this over was completed.'}
              {' '}No points were awarded.
              {existingPrediction.actualRuns != null &&
                ` ${existingPrediction.actualRuns} partial runs were recorded.`}
            </p>
          )}
          {['pending', 'locked'].includes(existingPrediction.status) && (
            <p className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-600">
              Result pending until the over is completed.
            </p>
          )}
        </div>
      ) : selectedLabel ? (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <p className="text-xs font-medium text-slate-500">Selected bucket</p>
          <p className="mt-1 text-lg font-bold text-slate-950">{selectedLabel}</p>
          <p className="mt-1 text-xs text-slate-500">Not submitted yet</p>
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-600">
          Choose a run bucket to see your selection here.
        </p>
      )}
    </section>
  )
}
