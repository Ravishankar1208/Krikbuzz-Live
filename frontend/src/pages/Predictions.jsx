import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import PredictionForm from '../components/prediction/PredictionForm.jsx'
import PredictionHistory from '../components/prediction/PredictionHistory.jsx'
import PredictionResult from '../components/prediction/PredictionResult.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import useLiveMatch from '../hooks/useLiveMatch.js'
import api from '../services/api.js'
import {
  getCurrentCycleNumber,
  getCurrentOver,
  getInningsLabel,
  getMatchName,
  getPredictionOverStatus,
} from '../utils/predictions.js'

export default function Predictions() {
  const { id } = useParams()
  const location = useLocation()
  const { user, isLoading: authLoading } = useAuth()
  const [initialMatch, setInitialMatch] = useState(null)
  const [initialBall, setInitialBall] = useState(null)
  const [predictions, setPredictions] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [predictionsError, setPredictionsError] = useState('')
  const [deliveryError, setDeliveryError] = useState('')
  const [formError, setFormError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [selectedBucket, setSelectedBucket] = useState('')
  const [target, setTarget] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const refreshTimerRef = useRef(null)
  const submissionInFlightRef = useRef(false)

  const refreshPredictions = useCallback(async () => {
    if (!user || authLoading) return
    try {
      const { data } = await api.get(`/predictions/${encodeURIComponent(id)}`)
      setPredictions(Array.isArray(data.predictions) ? data.predictions : [])
      setPredictionsError('')
    } catch (requestError) {
      setPredictionsError(
        requestError.response?.data?.message ||
        'Your predictions could not be refreshed.'
      )
    }
  }, [authLoading, id, user])

  const handleDelivery = useCallback((ball, scoreSnapshot) => {
    setDeliveryError('')
    const inningsEnded = (
      Number.isSafeInteger(scoreSnapshot?.currentInnings) &&
      scoreSnapshot.currentInnings !== ball.innings
    )
    const matchEnded = scoreSnapshot?.status === 'completed' ||
      (Number.isSafeInteger(scoreSnapshot?.cycleNumber) &&
        Number.isSafeInteger(ball.cycleNumber) &&
        scoreSnapshot.cycleNumber > ball.cycleNumber)
    if (
      ball.ballNumber === 6 &&
      !['wide', 'no-ball'].includes(ball.deliveryType)
      || inningsEnded
      || matchEnded
    ) {
      window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => {
        void refreshPredictions()
      }, 250)
    }
  }, [refreshPredictions])

  useEffect(() => () => {
    window.clearTimeout(refreshTimerRef.current)
  }, [])

  useEffect(() => {
    if (authLoading) return undefined

    let active = true
    async function loadPredictionPage() {
      setIsLoading(true)
      setError('')
      setPredictionsError('')
      setDeliveryError('')

      const [matchResult, predictionResult] = await Promise.allSettled([
        api.get(`/matches/${encodeURIComponent(id)}`),
        user
          ? api.get(`/predictions/${encodeURIComponent(id)}`)
          : Promise.resolve({ data: { predictions: [] } }),
      ])

      if (matchResult.status === 'rejected') {
        if (active) {
          setError(
            matchResult.reason.response?.data?.message ||
            'This match could not be loaded.'
          )
          setIsLoading(false)
        }
        return
      }

      const loadedMatch = matchResult.value.data.match
      let loadedBall = null
      let loadedDeliveryError = ''
      try {
        const { data } = await api.get(
          `/matches/${encodeURIComponent(id)}/balls`,
          {
            params: {
              since: Math.max(0, (loadedMatch.lastBallSeq || 0) - 1),
            },
          }
        )
        const balls = Array.isArray(data.balls) ? data.balls : []
        loadedBall = balls.sort((left, right) => left.seq - right.seq)[balls.length - 1] || null
      } catch (requestError) {
        loadedDeliveryError = requestError.response?.data?.message ||
          'The current delivery could not be checked.'
      }

      if (active) {
        setInitialMatch(loadedMatch)
        setInitialBall(loadedBall)
        setDeliveryError(loadedDeliveryError)

        if (predictionResult.status === 'fulfilled') {
          const results = predictionResult.value.data.predictions
          setPredictions(Array.isArray(results) ? results : [])
        } else {
          setPredictions([])
          setPredictionsError(
            predictionResult.reason.response?.data?.message ||
            'Your predictions could not be loaded.'
          )
        }
        setIsLoading(false)
      }
    }

    loadPredictionPage().catch((loadError) => {
      if (active) {
        setError(
          loadError.response?.data?.message ||
          loadError.message ||
          'This match could not be loaded.'
        )
        setIsLoading(false)
      }
    })
    return () => {
      active = false
    }
  }, [authLoading, id, reloadKey, user])

  const { match, latestBall, connectionStatus } = useLiveMatch(
    initialMatch,
    initialBall,
    handleDelivery
  )
  const cycleNumber = getCurrentCycleNumber(match, latestBall)
  const currentInnings = match?.currentInnings || 1
  const currentOver = getCurrentOver(match)
  const selectedInnings = target?.innings ?? currentInnings
  const selectedOver = target?.over ?? currentOver
  const targetStatus = getPredictionOverStatus(
    match,
    latestBall,
    selectedInnings,
    selectedOver
  )
  const existingPrediction = predictions.find((prediction) => (
    prediction.cycleNumber === cycleNumber &&
    prediction.innings === selectedInnings &&
    prediction.overNumber === selectedOver
  ))

  useEffect(() => {
    setSelectedBucket(existingPrediction?.predictedBucket || '')
    setFormError('')
  }, [cycleNumber, existingPrediction?._id, selectedInnings, selectedOver])

  async function handleSubmit(event) {
    event.preventDefault()
    if (submissionInFlightRef.current) return
    setFormError('')
    setConfirmation('')
    if (!user) {
      setFormError('Sign in before submitting a prediction.')
      return
    }
    if (!selectedBucket) {
      setFormError('Choose a run bucket before submitting.')
      return
    }
    if (existingPrediction) {
      setFormError('A prediction has already been submitted for this over.')
      return
    }
    if (targetStatus !== 'open') {
      setFormError(
        targetStatus === 'locked'
          ? 'This over has already started. Choose an open over.'
          : 'The over status could not be confirmed. Check the match and try again.'
      )
      return
    }

    submissionInFlightRef.current = true
    setIsSubmitting(true)
    try {
      const { data } = await api.post(
        `/matches/${encodeURIComponent(id)}/predictions`,
        {
          innings: selectedInnings,
          overNumber: selectedOver,
          predictedBucket: selectedBucket,
        }
      )
      const prediction = data?.prediction
      if (
        data?.success !== true ||
        !prediction ||
        prediction.matchId !== id ||
        prediction.innings !== selectedInnings ||
        prediction.overNumber !== selectedOver ||
        prediction.predictedBucket !== selectedBucket ||
        !Number.isSafeInteger(prediction.cycleNumber)
      ) {
        throw new Error('The server response was incomplete. Refresh your predictions before trying again.')
      }

      setPredictions((currentPredictions) => [
        ...currentPredictions.filter((current) => !(
          current.cycleNumber === prediction.cycleNumber &&
          current.innings === prediction.innings &&
          current.overNumber === prediction.overNumber
        )),
        prediction,
      ])
      setConfirmation('Your prediction has been submitted.')
      setSelectedBucket(prediction.predictedBucket)
    } catch (requestError) {
      setFormError(
        requestError.response?.data?.message ||
        'Your prediction could not be submitted. Please try again.'
      )
    } finally {
      submissionInFlightRef.current = false
      setIsSubmitting(false)
    }
  }

  const teamNames = match?.teams || []

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#2563EB]">
              Predictions <span className="px-1 text-slate-400">/</span> {id}
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              {match ? getMatchName(match) : 'Prediction centre'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Pick the total runs for an over before its first delivery. Each cycle and innings is scored separately.
            </p>
          </div>
          {match && (
            <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              connectionStatus === 'connected'
                ? 'bg-emerald-50 text-emerald-800'
                : connectionStatus === 'reconnecting'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-slate-100 text-slate-600'
            }`}>
              Match feed {connectionStatus}
            </span>
          )}
        </header>

        {isLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center" role="status">
            <p className="text-sm font-medium text-slate-600">Loading match and predictions…</p>
          </div>
        ) : error ? (
          <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
            <h2 className="text-lg font-bold text-slate-900">Unable to load prediction interface</h2>
            <p className="mt-2 text-sm text-rose-700">{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Try again
            </button>
          </section>
        ) : match ? (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
                    Live match
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-slate-950">{getMatchName(match)}</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {getInningsLabel(currentInnings)} · Over {currentOver}
                    <span className="px-2 text-slate-300">|</span>
                    {match.currentScore ?? '—'}/{match.wickets ?? '—'}
                    <span className="ml-1 text-slate-500">({match.overs ?? '—'} overs)</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {teamNames.map((team, index) => (
                    <span
                      key={team.shortName || team.name || index}
                      className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
                    >
                      {team.shortName || team.name}
                    </span>
                  ))}
                  <Link
                    to={`/matches/${encodeURIComponent(id)}`}
                    className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    Match centre
                  </Link>
                </div>
              </div>
            </section>

            {deliveryError && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
                {deliveryError}
                <button
                  type="button"
                  onClick={() => setReloadKey((key) => key + 1)}
                  className="ml-2 font-semibold underline"
                >
                  Check again
                </button>
              </p>
            )}
            {predictionsError && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
                {predictionsError}
              </p>
            )}

            {!authLoading && !user && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
                <p>Sign in to submit and view your match predictions.</p>
                <Link
                  to="/login"
                  state={{ from: location.pathname }}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
                >
                  Sign in
                </Link>
              </div>
            )}

            {formError && (
              <p id="prediction-form-error" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
                {formError}
              </p>
            )}

            <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
              <div className="space-y-6">
                <PredictionForm
                  match={match}
                  selectedInnings={selectedInnings}
                  selectedOver={selectedOver}
                  selectedBucket={selectedBucket}
                  onInningsChange={(innings) => {
                    setTarget({ innings, over: innings === currentInnings ? currentOver : 1 })
                    setConfirmation('')
                  }}
                  onOverChange={(over) => {
                    setTarget({ innings: selectedInnings, over })
                    setConfirmation('')
                  }}
                  onBucketChange={setSelectedBucket}
                  onSubmit={handleSubmit}
                  targetStatus={targetStatus}
                  existingPrediction={existingPrediction}
                  isAuthenticated={Boolean(user)}
                  isSubmitting={isSubmitting}
                  formError={formError}
                />
                <PredictionResult
                  confirmation={confirmation}
                  selectedBucket={selectedBucket}
                  existingPrediction={existingPrediction}
                  targetStatus={targetStatus}
                />
              </div>
              {user ? (
                <div className="space-y-4">
                  <PredictionHistory
                    predictions={predictions}
                    currentCycleNumber={cycleNumber}
                    match={match}
                    latestBall={latestBall}
                  />
                </div>
              ) : (
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h2 className="text-lg font-bold text-slate-950">Prediction history</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Sign in to see your submitted predictions, results, and points.
                  </p>
                </section>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
