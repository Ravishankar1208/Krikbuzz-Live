import { useEffect, useState } from 'react'
import api from '../services/api.js'
import PredictionMatchCard from '../components/prediction/PredictionMatchCard.jsx'

async function loadMatchEntry(match) {
  try {
    const { data } = await api.get(
      `/matches/${encodeURIComponent(match.matchId)}/balls`,
      { params: { since: Math.max(0, (match.lastBallSeq || 0) - 1) } }
    )
    const balls = Array.isArray(data.balls) ? data.balls : []
    return {
      match,
      latestBall: balls.sort((left, right) => left.seq - right.seq)[balls.length - 1] || null,
      ballError: '',
    }
  } catch (error) {
    return {
      match,
      latestBall: null,
      ballError: error.response?.data?.message || 'Current delivery could not be checked.',
    }
  }
}

export default function PredictionOverview() {
  const [entries, setEntries] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    async function loadMatches() {
      setIsLoading(true)
      setError('')
      try {
        const { data } = await api.get('/matches', {
          params: { status: 'live', limit: 50, page: 1 },
        })
        let liveMatches = (Array.isArray(data.matches) ? data.matches : [])
          .filter((match) => match.status === 'live' && match.matchId)
        if (!liveMatches.some((match) => match.provider === 'sportmonks')) {
          try {
            const demoResponse = await api.get('/matches/demo')
            const demoMatch = demoResponse.data?.match
            if (demoMatch?.status === 'live') {
              liveMatches = [
                ...liveMatches.filter((match) => match.matchId !== 'demo'),
                demoMatch,
              ]
            }
          } catch (_error) {}
        }
        liveMatches = liveMatches.sort((left, right) => {
          if (left.provider === 'sportmonks' && right.provider !== 'sportmonks') return -1
          if (right.provider === 'sportmonks' && left.provider !== 'sportmonks') return 1
          return String(left.matchId).localeCompare(String(right.matchId))
        })
        const liveEntries = await Promise.all(liveMatches.map(loadMatchEntry))
        if (active) setEntries(liveEntries)
      } catch (requestError) {
        if (active) {
          setError(
            requestError.response?.data?.message ||
            'Live matches could not be loaded.'
          )
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }

    loadMatches()
    const interval = window.setInterval(() => {
      if (active) void loadMatches()
    }, 1000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [reloadKey])

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
              Play along
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              Match predictions
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Predict an over&apos;s total before its first delivery. Each prediction is tied to its match cycle and innings.
            </p>
          </div>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
            10 points exact · 3 points adjacent
          </span>
        </header>

        <section aria-labelledby="prediction-matches-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
                Live now
              </p>
              <h2
                id="prediction-matches-heading"
                className="mt-1 text-xl font-bold tracking-tight text-slate-900"
              >
                Choose a match
              </h2>
            </div>
            {!isLoading && !error && entries.length > 0 && (
              <span className="text-sm text-slate-500">
                {entries.length} live match{entries.length === 1 ? '' : 'es'}
              </span>
            )}
          </div>

          {isLoading ? (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center" role="status">
              <p className="text-sm font-medium text-slate-600">Loading live matches…</p>
            </div>
          ) : error ? (
            <div className="mt-5 rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
              <p className="text-sm text-rose-700">{error}</p>
              <button
                type="button"
                onClick={() => setReloadKey((key) => key + 1)}
                className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Try again
              </button>
            </div>
          ) : entries.length > 0 ? (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              {entries.map((entry) => (
                <PredictionMatchCard key={entry.match.matchId} entry={entry} />
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-lg font-bold text-blue-700">
                —
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                No live matches are available
              </h3>
              <p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-slate-500">
                Predictions will appear here when a match is live.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
