import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api.js'
import useSocket from '../hooks/useSocket.js'
import LiveMatchCard from '../components/home/LiveMatchCard.jsx'
import RecentResults from '../components/home/RecentResults.jsx'
import UpcomingMatchCard from '../components/home/UpcomingMatchCard.jsx'

const quickLinks = [
  {
    mark: 'P',
    title: 'Predictions',
    description: 'Make your call before the next over.',
    to: '/predictions/overview',
  },
  {
    mark: '#',
    title: 'Leaderboard',
    description: 'See how fans are climbing the table.',
    to: '/leaderboard/overall',
  },
  {
    mark: 'F',
    title: 'Fan Chat',
    description: 'Share the matchday moments with fans.',
    to: '/chat/general',
  },
  {
    mark: 'AI',
    title: 'Ask the Match AI',
    description: 'Get answers to your cricket questions.',
    to: '/ask/match',
  },
]

function EmptyState({ title, description }) {
  return (
    <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-9 text-center">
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

export default function Home() {
  const [matches, setMatches] = useState([])
  const [matchesLoading, setMatchesLoading] = useState(true)
  const [matchesError, setMatchesError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const refreshMatches = useCallback(() => {
    api.get('/matches')
      .then(({ data }) => {
        const incomingMatches = Array.isArray(data.matches) ? data.matches : []
        setMatches((currentMatches) => {
          const currentDemo = currentMatches.find((match) => match.matchId === 'demo')
          const incomingDemo = incomingMatches.find((match) => match.matchId === 'demo')
          if (
            currentDemo &&
            incomingDemo &&
            (incomingDemo.lastBallSeq || 0) < (currentDemo.lastBallSeq || 0)
          ) {
            return incomingMatches.map((match) => (
              match.matchId === 'demo' ? currentDemo : match
            ))
          }
          return incomingMatches
        })
        setMatchesError('')
      })
      .catch((error) => {
        setMatchesError(
          error.response?.data?.message || 'Live matches could not be refreshed.'
        )
      })
  }, [])

  const updateDemoScore = useCallback((_ball, scoreSnapshot) => {
    if (
      !scoreSnapshot ||
      scoreSnapshot.matchId !== 'demo' ||
      !Number.isSafeInteger(scoreSnapshot.lastBallSeq)
    ) return

    setMatches((currentMatches) => currentMatches.map((match) => (
      match.matchId === 'demo' &&
      (match.lastBallSeq || 0) <= scoreSnapshot.lastBallSeq
        ? { ...match, ...scoreSnapshot }
        : match
    )))
  }, [])

  useEffect(() => {
    let active = true
    api.get('/matches')
      .then(({ data }) => {
        if (active) setMatches(data.matches || [])
      })
      .catch((error) => {
        if (active) {
          setMatchesError(
            error.response?.data?.message || 'Live matches could not be loaded.'
          )
        }
      })
      .finally(() => {
        if (active) setMatchesLoading(false)
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  const demoMatch = matches.find((match) => match.matchId === 'demo')
  useSocket({
    matchId: 'demo',
    since: demoMatch?.lastBallSeq || 0,
    onBall: updateDemoScore,
    onOpen: refreshMatches,
    enabled: demoMatch?.status === 'live',
  })

  const liveMatches = matches.filter((match) => match.status === 'live')
  const upcomingMatches = matches.filter((match) => match.status === 'upcoming')
  const recentResults = matches
    .filter((match) => match.status === 'completed')
    .map((match) => ({
      ...match,
      id: match.matchId,
      teams: (match.teams || []).map((team, index) => ({
        ...team,
        score: (match.inningsScores || [])
          .find((innings) => innings.battingTeamIndex === index)?.runs,
      })),
    }))

  return (
    <div className="bg-slate-50">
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
              to="/matches/demo"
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
              to="/matches/demo"
              className="text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              All matches <span aria-hidden="true">→</span>
            </Link>
          </div>
          {matchesError ? (
            <div className="mt-5 rounded-2xl border border-rose-200 bg-white px-6 py-7 text-center">
              <p className="text-sm text-rose-700" role="alert">{matchesError}</p>
              <button
                type="button"
                onClick={() => {
                  setMatchesError('')
                  setMatchesLoading(true)
                  setReloadKey((key) => key + 1)
                }}
                className="mt-3 text-sm font-semibold text-[#2563EB]"
              >
                Try again
              </button>
            </div>
          ) : matchesLoading ? (
            <EmptyState
              title="Loading live matches"
              description="Fetching the latest match details."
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
          {upcomingMatches.length > 0 ? (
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

        <RecentResults results={recentResults} />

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
