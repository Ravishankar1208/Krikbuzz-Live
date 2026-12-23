import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import LeaderboardTable from '../components/leaderboard/LeaderboardTable.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import useLiveMatch from '../hooks/useLiveMatch.js'
import api from '../services/api.js'
import { getMatchName } from '../utils/predictions.js'

export default function Leaderboard() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, isLoading: authLoading } = useAuth()
  const [matches, setMatches] = useState([])
  const [selectedMatchId, setSelectedMatchId] = useState(
    id === 'overall' ? '' : id
  )
  const [entries, setEntries] = useState([])
  const [matchesLoading, setMatchesLoading] = useState(true)
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)
  const [matchesError, setMatchesError] = useState('')
  const [leaderboardError, setLeaderboardError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const refreshTimerRef = useRef(null)

  useEffect(() => {
    let active = true
    async function loadMatches() {
      setMatchesLoading(true)
      setMatchesError('')
      try {
        const { data } = await api.get('/matches')
        if (active) setMatches(Array.isArray(data.matches) ? data.matches : [])
      } catch (requestError) {
        if (active) {
          setMatchesError(
            requestError.response?.data?.message ||
            'Matches could not be loaded.'
          )
        }
      } finally {
        if (active) setMatchesLoading(false)
      }
    }

    loadMatches()
    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    if (matchesLoading || matches.length === 0) return
    if (id !== 'overall') {
      setSelectedMatchId(id)
      return
    }

    const defaultMatch = matches.find((match) => match.status === 'live') || matches[0]
    if (defaultMatch?.matchId) {
      setSelectedMatchId(defaultMatch.matchId)
      navigate(`/leaderboard/${encodeURIComponent(defaultMatch.matchId)}`, {
        replace: true,
      })
    }
  }, [id, matches, matchesLoading, navigate])

  const refreshLeaderboard = useCallback(async () => {
    if (!selectedMatchId || !user || authLoading) return
    try {
      const { data } = await api.get(
        `/predictions/${encodeURIComponent(selectedMatchId)}/leaderboard`
      )
      setEntries(Array.isArray(data.leaderboard) ? data.leaderboard : [])
      setLeaderboardError('')
    } catch (requestError) {
      setLeaderboardError(
        requestError.response?.data?.message ||
        'The leaderboard could not be loaded.'
      )
    }
  }, [authLoading, selectedMatchId, user])

  useEffect(() => {
    if (authLoading || !selectedMatchId || !user) {
      setEntries([])
      setLeaderboardLoading(false)
      return undefined
    }

    let active = true
    async function loadLeaderboard() {
      setLeaderboardLoading(true)
      setLeaderboardError('')
      try {
        const { data } = await api.get(
          `/predictions/${encodeURIComponent(selectedMatchId)}/leaderboard`
        )
        if (active) {
          setEntries(Array.isArray(data.leaderboard) ? data.leaderboard : [])
        }
      } catch (requestError) {
        if (active) {
          setLeaderboardError(
            requestError.response?.data?.message ||
            'The leaderboard could not be loaded.'
          )
        }
      } finally {
        if (active) setLeaderboardLoading(false)
      }
    }

    loadLeaderboard()
    return () => {
      active = false
    }
  }, [authLoading, selectedMatchId, user])

  const handleDelivery = useCallback((ball) => {
    if (
      ball.ballNumber === 6 &&
      !['wide', 'no-ball'].includes(ball.deliveryType)
    ) {
      window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => {
        void refreshLeaderboard()
      }, 250)
    }
  }, [refreshLeaderboard])

  useEffect(() => () => {
    window.clearTimeout(refreshTimerRef.current)
  }, [])

  const selectedMatch = matches.find((match) => match.matchId === selectedMatchId)
  const { match: liveMatch, connectionStatus } = useLiveMatch(
    selectedMatch,
    null,
    handleDelivery
  )
  const currentUserId = user?.id ? String(user.id) : ''

  function handleMatchChange(event) {
    const nextMatchId = event.target.value
    if (nextMatchId) {
      navigate(`/leaderboard/${encodeURIComponent(nextMatchId)}`)
    }
  }

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
              Matchday rankings
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              Leaderboard
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Rankings are based on points earned from scored over predictions.
            </p>
          </div>
          {liveMatch?.status === 'live' && (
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

        {matchesError ? (
          <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
            <p className="text-sm text-rose-700">{matchesError}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Try again
            </button>
          </section>
        ) : matchesLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center" role="status">
            <p className="text-sm font-medium text-slate-600">Loading matches…</p>
          </div>
        ) : matches.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <h2 className="text-base font-semibold text-slate-900">No matches available</h2>
            <p className="mt-1 text-sm text-slate-500">
              Match leaderboards will appear once matches are available.
            </p>
          </div>
        ) : (
          <>
            <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-5">
              <div>
                <label
                  htmlFor="leaderboard-match"
                  className="block text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  Match
                </label>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {getMatchName(liveMatch || selectedMatch)}
                </p>
              </div>
              <select
                id="leaderboard-match"
                value={selectedMatchId}
                onChange={handleMatchChange}
                className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100 sm:mt-0 sm:max-w-sm"
              >
                {matches.map((match) => (
                  <option key={match.matchId} value={match.matchId}>
                    {getMatchName(match)} · {match.status}
                  </option>
                ))}
              </select>
            </section>

            {!authLoading && !user && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
                <p>Sign in to see match rankings and highlight your position.</p>
                <Link
                  to="/login"
                  state={{ from: `/leaderboard/${encodeURIComponent(selectedMatchId)}` }}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
                >
                  Sign in
                </Link>
              </div>
            )}

            {leaderboardError ? (
              <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
                <p className="text-sm text-rose-700">{leaderboardError}</p>
                <button
                  type="button"
                  onClick={() => void refreshLeaderboard()}
                  className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Try again
                </button>
              </section>
            ) : leaderboardLoading || authLoading ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center" role="status">
                <p className="text-sm font-medium text-slate-600">Loading leaderboard…</p>
              </div>
            ) : !user ? null : entries.length > 0 ? (
              <section
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                aria-labelledby="leaderboard-table-heading"
              >
                <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
                    {liveMatch?.status === 'live' ? 'Live match' : 'Match results'}
                  </p>
                  <h2 id="leaderboard-table-heading" className="mt-1 text-lg font-bold text-slate-950">
                    {getMatchName(liveMatch || selectedMatch)}
                  </h2>
                </div>
                <LeaderboardTable
                  entries={entries}
                  currentUserId={currentUserId}
                />
              </section>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                <h2 className="text-base font-semibold text-slate-900">
                  No predictions scored yet
                </h2>
                <p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-slate-500">
                  This match leaderboard will populate when players submit predictions and an over is scored.
                </p>
                <Link
                  to={`/predictions/${encodeURIComponent(selectedMatchId)}`}
                  className="mt-4 inline-flex rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Make a prediction
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
