import { predictionBuckets, getInningsLabel } from '../../utils/predictions.js'

export default function PredictionForm({
  match,
  selectedInnings,
  selectedOver,
  selectedBucket,
  onInningsChange,
  onOverChange,
  onBucketChange,
  onSubmit,
  targetStatus,
  existingPrediction,
  isAuthenticated,
  isSubmitting,
  formError,
}) {
  const maximumOvers = Math.max(1, match?.oversPerInnings || 20)
  const isLocked = targetStatus === 'locked'
  const canSubmit = (
    isAuthenticated &&
    targetStatus === 'open' &&
    !existingPrediction &&
    !isSubmitting &&
    Boolean(selectedBucket)
  )

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      aria-labelledby="prediction-form-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
            Pick the total
          </p>
          <h2 id="prediction-form-heading" className="mt-1 text-lg font-bold text-slate-950">
            Over prediction
          </h2>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${
          isLocked
            ? 'bg-amber-50 text-amber-800'
            : targetStatus === 'open'
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-slate-100 text-slate-600'
        }`}>
          {isLocked ? 'Locked' : targetStatus === 'open' ? 'Open' : 'Checking status'}
        </span>
      </div>

      <form className="mt-5 space-y-5" onSubmit={onSubmit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="prediction-innings"
              className="block text-sm font-semibold text-slate-700"
            >
              Innings
            </label>
            <select
              id="prediction-innings"
              aria-describedby={formError ? 'prediction-form-error' : undefined}
              value={selectedInnings}
              onChange={(event) => onInningsChange(Number(event.target.value))}
              disabled={isSubmitting}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            >
              {[1, 2].map((innings) => (
                <option key={innings} value={innings}>
                  {getInningsLabel(innings)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="prediction-over"
              className="block text-sm font-semibold text-slate-700"
            >
              Over
            </label>
            <select
              id="prediction-over"
              aria-describedby={formError ? 'prediction-form-error' : undefined}
              value={selectedOver}
              onChange={(event) => onOverChange(Number(event.target.value))}
              disabled={isSubmitting}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            >
              {Array.from({ length: maximumOvers }, (_value, index) => index + 1).map((over) => (
                <option key={over} value={over}>Over {over}</option>
              ))}
            </select>
          </div>
        </div>

        <fieldset aria-describedby={formError ? 'prediction-form-error' : undefined}>
          <legend className="text-sm font-semibold text-slate-700">
            How many runs will be scored?
          </legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {predictionBuckets.map((bucket) => {
              const isSelected = selectedBucket === bucket.value
              return (
                <label
                  key={bucket.value}
                  className={`flex min-h-20 cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 transition ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100'
                      : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                  } ${isLocked || existingPrediction ? 'cursor-not-allowed opacity-75' : ''}`}
                >
                  <span className="font-bold text-slate-900">{bucket.label}</span>
                  <input
                    type="radio"
                    name="predictedBucket"
                    value={bucket.value}
                    checked={isSelected}
                    onChange={() => onBucketChange(bucket.value)}
                    disabled={isSubmitting || isLocked || Boolean(existingPrediction)}
                    className="h-4 w-4 accent-blue-700"
                  />
                </label>
              )
            })}
          </div>
        </fieldset>

        <p className="text-xs leading-5 text-slate-500">
          Exact bucket: 10 points · Adjacent bucket: 3 points · Otherwise: 0 points.
          Predictions lock when the first delivery of the over begins.
        </p>

        {isLocked && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
            This over has started. Choose an over that is still open to submit a prediction.
          </p>
        )}
        {targetStatus === 'unknown' && (
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700" role="status">
            The current delivery could not be verified. Reload the match before submitting.
          </p>
        )}
        {existingPrediction && (
          <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" role="status">
            You have already submitted a prediction for this match cycle, innings, and over.
          </p>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="inline-flex w-full items-center justify-center rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700"
        >
          {isSubmitting ? 'Submitting…' : 'Submit prediction'}
        </button>
      </form>
    </section>
  )
}
