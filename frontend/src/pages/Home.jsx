import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api.js'
import useSocket from '../hooks/useSocket.js'
import LiveMatchCard from '../components/home/LiveMatchCard.jsx'
import RecentResults from '../components/home/RecentResults.jsx'
import UpcomingMatchCard from '../components/home/UpcomingMatchCard.jsx'
import { formatMatchDate, formatMatchDateTime } from '../utils/matchDate.js'

function EmptyState({ title, description, isLoading = false }) {
  return (
    <div
      className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-9 text-center"
      role={isLoading ? 'status' : undefined}
    >
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-lg font-semibold text-blue-700">
        —
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
      <p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-slate-500">
        {description}
      </p>
    </div>
  )
}

function getRequestErrorMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

function LiveMatchSubscriptions({ liveMatches, onBall, onMatchUpdate }) {
  return liveMatches.map((match) => (
    <LiveMatchSubscription
      key={match.matchId}
      match={match}
      onBall={onBall}
      onMatchUpdate={onMatchUpdate}
    />
  ))
}

function LiveMatchSubscription({ match, onBall, onMatchUpdate }) {
  useSocket({
    matchId: match.matchId,
    since: match.lastBallSeq || 0,
    onBall,
    onMatchUpdate,
    enabled: Boolean(match.matchId) && match.status === 'live',
  })
  return null
}

export default function Home() {
  const [liveMatches, setLiveMatches] = useState([])
  const [upcomingMatches, setUpcomingMatches] = useState([])
  const [recentResults, setRecentResults] = useState([])
  const [liveMatchesLoading, setLiveMatchesLoading] = useState(true)
  const [upcomingMatchesLoading, setUpcomingMatchesLoading] = useState(true)
  const [recentResultsLoading, setRecentResultsLoading] = useState(true)
  const [liveMatchesError, setLiveMatchesError] = useState('')
  const [upcomingMatchesError, setUpcomingMatchesError] = useState('')
  const [recentResultsError, setRecentResultsError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const updateLiveScore = useCallback((_ball, scoreSnapshot) => {
    if (
      !scoreSnapshot ||
      !Number.isSafeInteger(scoreSnapshot.lastBallSeq)
    ) return

    setLiveMatches((currentMatches) => currentMatches.map((match) => (
      match.matchId === scoreSnapshot.matchId &&
      (match.lastBallSeq || 0) <= scoreSnapshot.lastBallSeq
        ? { ...match, ...scoreSnapshot }
        : match
    )))
  }, [])

  const updateLiveMatch = useCallback((message) => {
    const scoreSnapshot = message?.score
    if (!scoreSnapshot?.matchId) return
    setLiveMatches((currentMatches) => currentMatches.map((match) => (
      match.matchId === scoreSnapshot.matchId
        ? { ...match, ...scoreSnapshot }
        : match
    )))
  }, [])

  useEffect(() => {
    let active = true
    setLiveMatchesLoading(true)
    setUpcomingMatchesLoading(true)
    setRecentResultsLoading(true)

    api.get('/matches', { params: { status: 'live', limit: 50, page: 1 } })
      .then(({ data }) => {
        if (!active) return
        setLiveMatches(Array.isArray(data.matches) ? data.matches : [])
        setLiveMatchesError('')
      })
      .catch((error) => {
        if (active) {
          setLiveMatchesError(
            getRequestErrorMessage(error, 'Live matches could not be loaded.')
          )
        }
      })
      .finally(() => {
        if (active) setLiveMatchesLoading(false)
      })

    api.get('/matches', { params: { status: 'upcoming', limit: 12, page: 1 } })
      .then(({ data }) => {
        if (!active) return
        setUpcomingMatches(Array.isArray(data.matches) ? data.matches : [])
        setUpcomingMatchesError('')
      })
      .catch((error) => {
        if (active) {
          setUpcomingMatchesError(
            getRequestErrorMessage(error, 'Upcoming matches could not be loaded.')
          )
        }
      })
      .finally(() => {
        if (active) setUpcomingMatchesLoading(false)
      })

    api.get('/matches', { params: { status: 'completed', limit: 4, page: 1 } })
      .then(({ data }) => {
        if (!active) return
        setRecentResults(
          (Array.isArray(data.matches) ? data.matches : [])
            .slice(0, 4)
            .map((match) => ({ ...match, id: match.matchId }))
          )
        setRecentResultsError('')
      })
      .catch((error) => {
        if (active) {
          setRecentResultsError(
            getRequestErrorMessage(error, 'Recent results could not be loaded.')
          )
        }
      })
      .finally(() => {
        if (active) setRecentResultsLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    const interval = window.setInterval(() => {
      api.get('/matches', { params: { status: 'live', limit: 50, page: 1 } })
        .then(({ data }) => {
          setLiveMatches(Array.isArray(data.matches) ? data.matches : [])
          setLiveMatchesError('')
        })
        .catch(() => {})

      api.get('/matches', { params: { status: 'upcoming', limit: 12, page: 1 } })
        .then(({ data }) => {
          setUpcomingMatches(Array.isArray(data.matches) ? data.matches : [])
          setUpcomingMatchesError('')
        })
        .catch(() => {})

      api.get('/matches', { params: { status: 'completed', limit: 4, page: 1 } })
        .then(({ data }) => {
          setRecentResults(
            (Array.isArray(data.matches) ? data.matches : [])
              .slice(0, 4)
              .map((match) => ({ ...match, id: match.matchId }))
          )
          setRecentResultsError('')
        })
        .catch(() => {})
    }, 1000)
    return () => window.clearInterval(interval)
  }, [])

  const preferredMatchId =
    liveMatches[0]?.matchId ||
    upcomingMatches[0]?.matchId ||
    recentResults[0]?.matchId ||
    null
  const quickLinks = [
    {
      mark: 'P',
      title: 'Predictions',
      description: 'Make your call before the next over.',
      to: preferredMatchId ? `/predictions/${preferredMatchId}` : '/predictions/overview',
    },
    {
      mark: '#',
      title: 'Leaderboard',
      description: 'See how fans are climbing the table.',
      to: preferredMatchId ? `/leaderboard/${preferredMatchId}` : '/leaderboard/overall',
    },
    {
      mark: 'F',
      title: 'Fan Chat',
      description: 'Share the matchday moments with fans.',
      to: preferredMatchId ? `/chat/${preferredMatchId}` : '/chat/general',
    },
    {
      mark: 'AI',
      title: 'Ask the Match AI',
      description: 'Get answers to your cricket questions.',
      to: preferredMatchId ? `/ask/${preferredMatchId}` : '/ask/match',
    },
  ]

  return (
    <div className="bg-slate-50">
      <LiveMatchSubscriptions
        liveMatches={liveMatches}
        onBall={updateLiveScore}
        onMatchUpdate={updateLiveMatch}
      />
      <div className="mx-auto max-w-7xl px-4 pb-14 pt-7 sm:px-6 sm:pt-10 lg:px-8">
        <section className="grid gap-8 overflow-hidden rounded-3xl bg-slate-950 px-6 py-9 text-white shadow-xl sm:px-10 sm:py-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:px-14 lg:py-14">
          <div className="relative z-10">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Made for matchday
            </p>
            <h1 className="mt-5 text-4xl font-black tracking-tight sm:text-5xl lg:text-6xl">
              Krikbuzz <span className="text-emerald-400">Live</span>
            </h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-slate-300 sm:text-lg">
              Stay close to every moment of cricket with match updates,
              ball-by-ball coverage, and a community that shares your passion.
            </p>
            <Link
              to="/matches"
              className="mt-7 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-950/30 transition hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
            >
              View Matches
              <span aria-hidden="true">→</span>
            </Link>
          </div>

          <div
            aria-hidden="true"
            className="relative mx-auto flex h-52 w-full max-w-sm items-center justify-center sm:h-60 lg:h-64"
          >
            <div className="absolute h-48 w-48 rounded-full border border-blue-300/20 sm:h-56 sm:w-56" />
            <div className="absolute h-36 w-36 rounded-full border border-emerald-300/25 sm:h-44 sm:w-44" />
            <div className="relative flex h-40 w-24 items-center justify-center rounded-[50%] border border-emerald-200/30 bg-emerald-400/10">
              <div className="flex h-24 w-10 items-center justify-center border-y border-dashed border-emerald-100/70 bg-emerald-300/10">
                <span className="h-8 w-px bg-emerald-100/70" />
              </div>
            </div>
            <span className="absolute right-2 top-5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 sm:right-4">
              Every over matters
            </span>
            <span className="absolute bottom-3 left-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 sm:left-3">
              Follow the game
            </span>
          </div>
        </section>

        <section className="mt-12" aria-labelledby="live-matches-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
                Match centre
              </p>
              <h2
                id="live-matches-heading"
                className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
              >
                Live matches
              </h2>
            </div>
            <Link
              to="/matches"
              className="text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              All matches <span aria-hidden="true">→</span>
            </Link>
          </div>
          {liveMatchesError ? (
            <div className="mt-5 rounded-2xl border border-rose-200 bg-white px-6 py-7 text-center">
              <p className="text-sm text-rose-700" role="alert">{liveMatchesError}</p>
              <button
                type="button"
                onClick={() => {
                  setLiveMatchesError('')
                  setLiveMatchesLoading(true)
                  setReloadKey((key) => key + 1)
                }}
                className="mt-3 text-sm font-semibold text-[#2563EB]"
              >
                Try again
              </button>
            </div>
          ) : liveMatchesLoading ? (
            <EmptyState
              title="Loading live matches"
              description="Fetching the latest match details."
              isLoading
            />
          ) : liveMatches.length > 0 ? (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              {liveMatches.map((match) => (
                <LiveMatchCard key={match.matchId} match={match} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No live matches right now"
              description="Live match details will appear here when they are available."
            />
          )}
        </section>

        <section className="mt-12" aria-labelledby="upcoming-matches-heading">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
              Coming up
            </p>
            <h2
              id="upcoming-matches-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Upcoming matches
            </h2>
          </div>
          {upcomingMatchesLoading ? (
            <EmptyState
              title="Loading upcoming matches"
              description="Fetching the latest match details."
              isLoading
            />
          ) : upcomingMatchesError ? (
            <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {upcomingMatchesError}
            </p>
          ) : upcomingMatches.length > 0 ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {upcomingMatches.map((match) => (
                <UpcomingMatchCard key={match.matchId || match.id} match={match} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No upcoming matches to show"
              description="Check back soon for confirmed fixtures and schedules."
            />
          )}
        </section>

        <RecentResults
          results={recentResults}
          isLoading={recentResultsLoading}
          error={recentResultsError}
        />

        <section className="mt-12" aria-labelledby="quick-access-heading">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
              Make it your matchday
            </p>
            <h2
              id="quick-access-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Quick access
            </h2>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {quickLinks.map((item) => (
              <Link
                key={item.title}
                to={item.to}
                className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-sm font-bold text-blue-700">
                  {item.mark}
                </span>
                <h3 className="mt-4 font-semibold text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-1 min-h-10 text-sm leading-5 text-slate-500">
                  {item.description}
                </p>
                <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 group-hover:text-blue-900">
                  Explore <span aria-hidden="true">→</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
