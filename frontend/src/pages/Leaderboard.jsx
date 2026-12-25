import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import LeaderboardPodium from '../components/leaderboard/LeaderboardPodium.jsx'
import LeaderboardTable from '../components/leaderboard/LeaderboardTable.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import useSocket from '../hooks/useSocket.js'
import api from '../services/api.js'
import { getMatchName } from '../utils/predictions.js'

function getMatchesError(error) {
  if (error.response?.status === 502 || error.code === 'ERR_NETWORK') {
    return 'The match service is unavailable. Check the backend connection and try again.'
  }
  return error.response?.data?.message || 'Match list could not be loaded.'
}

function getLeaderboardError(error) {
  if (error.response?.status === 502 || error.code === 'ERR_NETWORK') {
    return 'The leaderboard service is unavailable. Check the backend connection and try again.'
  }
  return error.response?.data?.message || 'The leaderboard could not be loaded.'
}

function LeaderboardSkeleton() {
  return (
    <div role="status" aria-label="Loading leaderboard" className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <div key={item} className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="my-4 h-8 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
      <span className="sr-only">Loading leaderboard…</span>
    </div>
  )
}

export default function Leaderboard() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, isLoading: authLoading } = useAuth()
  const [view, setView] = useState(id === 'overall' ? 'overall' : 'match')
  const [selectedMatchId, setSelectedMatchId] = useState(id === 'overall' ? '' : id)
  const [matches, setMatches] = useState([])
  const [matchesLoading, setMatchesLoading] = useState(false)
  const [matchesError, setMatchesError] = useState('')
  const [matchesRetryKey, setMatchesRetryKey] = useState(0)
  const [entries, setEntries] = useState([])
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)
  const [leaderboardAvailable, setLeaderboardAvailable] = useState(false)
  const [leaderboardError, setLeaderboardError] = useState('')
  const [leaderboardRetryKey, setLeaderboardRetryKey] = useState(0)

  useEffect(() => {
    if (id === 'overall') {
      setView('overall')
      setSelectedMatchId('')
    } else {
      setView('match')
      setSelectedMatchId(id)
    }
  }, [id])

  useEffect(() => {
    if (view !== 'match') return undefined

    let active = true
    async function loadMatches() {
      setMatchesLoading(true)
      setMatchesError('')
      try {
        const { data } = await api.get('/matches')
        if (!Array.isArray(data?.matches)) {
          throw new Error('The match service returned an unexpected response.')
        }
        if (active) {
          setMatches([...data.matches].sort((left, right) => {
            if (left.status === 'live' && right.status !== 'live') return -1
            if (right.status === 'live' && left.status !== 'live') return 1
            return 0
          }))
        }
      } catch (error) {
        if (active) setMatchesError(getMatchesError(error))
      } finally {
        if (active) setMatchesLoading(false)
      }
    }

    void loadMatches()
    return () => {
      active = false
    }
  }, [matchesRetryKey, view])

  useEffect(() => {
    if (
      view !== 'match' ||
      id !== 'overall' ||
      matchesLoading ||
      matchesError ||
      matches.length === 0
    ) return

    const defaultMatch =
      matches.find((match) => match.status === 'live' && match.provider === 'sportmonks') ||
      matches.find((match) => match.status === 'live') ||
      matches[0]
    if (defaultMatch?.matchId) {
      setSelectedMatchId(defaultMatch.matchId)
      navigate(`/leaderboard/${encodeURIComponent(defaultMatch.matchId)}`)
    }
  }, [id, matches, matchesError, matchesLoading, navigate, view])

  useEffect(() => {
    if (authLoading) return undefined
    if (!user) {
      setEntries([])
      setLeaderboardLoading(false)
      setLeaderboardAvailable(false)
      setLeaderboardError('')
      return undefined
    }
    if (view === 'match' && !selectedMatchId) {
      setEntries([])
      setLeaderboardLoading(false)
      setLeaderboardError('')
      return undefined
    }

    let active = true
    const endpoint = view === 'overall'
      ? '/leaderboard/overall'
      : `/predictions/${encodeURIComponent(selectedMatchId)}/leaderboard`

    async function loadLeaderboard() {
      setLeaderboardLoading(true)
      setLeaderboardError('')
      try {
        const { data } = await api.get(endpoint)
        if (!Array.isArray(data?.leaderboard)) {
          throw new Error('The leaderboard service returned an unexpected response.')
        }
        if (active) {
          setEntries(data.leaderboard)
          setLeaderboardAvailable(true)
        }
      } catch (error) {
        if (active) {
          setEntries([])
          setLeaderboardAvailable(false)
          setLeaderboardError(getLeaderboardError(error))
        }
      } finally {
        if (active) setLeaderboardLoading(false)
      }
    }

    void loadLeaderboard()
    return () => {
      active = false
    }
  }, [authLoading, leaderboardRetryKey, selectedMatchId, user, view])

  const handleLeaderboardUpdate = useCallback((event) => {
    if (view === 'overall' || event.matchId === selectedMatchId) {
      setLeaderboardRetryKey((key) => key + 1)
    }
  }, [selectedMatchId, view])

  const connectionStatus = useSocket({
    channels: ['leaderboard'],
    enabled: !authLoading && Boolean(user) && leaderboardAvailable,
    onLeaderboardUpdate: handleLeaderboardUpdate,
  })

  const currentUserId = user?.id || user?._id
    ? String(user.id || user._id)
    : ''
  const selectedMatch = matches.find((match) => match.matchId === selectedMatchId)

  function openOverallView() {
    setView('overall')
    navigate('/leaderboard/overall')
  }

  function openMatchView() {
    setView('match')
    if (matches.length > 0) {
      const defaultMatch =
        matches.find((match) => match.status === 'live' && match.provider === 'sportmonks') ||
        matches.find((match) => match.status === 'live') ||
        matches[0]
      if (defaultMatch?.matchId) {
        navigate(`/leaderboard/${encodeURIComponent(defaultMatch.matchId)}`)
      }
    }
  }

  function handleMatchChange(event) {
    const nextMatchId = event.target.value
    if (nextMatchId) {
      navigate(`/leaderboard/${encodeURIComponent(nextMatchId)}`)
    }
  }

  const retryMatches = () => setMatchesRetryKey((key) => key + 1)
  const retryLeaderboard = () => setLeaderboardRetryKey((key) => key + 1)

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
              Rankings include completed, scored predictions only.
            </p>
          </div>
          {leaderboardAvailable && (
            <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              connectionStatus === 'connected'
                ? 'bg-emerald-50 text-emerald-800'
                : connectionStatus === 'reconnecting'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-slate-100 text-slate-600'
            }`}>
              Live updates {connectionStatus}
            </span>
          )}
        </header>

        <nav className="mb-6 flex w-full max-w-md rounded-xl border border-slate-200 bg-white p-1 shadow-sm" aria-label="Leaderboard type">
          <button
            type="button"
            aria-pressed={view === 'overall'}
            onClick={openOverallView}
            className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-bold transition ${
              view === 'overall'
                ? 'bg-[#0B1B3A] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Overall
          </button>
          <button
            type="button"
            aria-pressed={view === 'match'}
            onClick={openMatchView}
            className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-bold transition ${
              view === 'match'
                ? 'bg-[#0B1B3A] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Match-wise
          </button>
        </nav>

        {view === 'match' && (
          <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-5">
            <div className="min-w-0">
              <label
                htmlFor="leaderboard-match"
                className="block text-xs font-bold uppercase tracking-wide text-slate-500"
              >
                Match
              </label>
              <p className="mt-1 truncate text-sm font-semibold text-slate-900">
                {selectedMatch ? getMatchName(selectedMatch) : 'Select a match'}
              </p>
            </div>
            <select
              id="leaderboard-match"
              value={selectedMatchId}
              onChange={handleMatchChange}
              disabled={matchesLoading || matches.length === 0}
              className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 sm:mt-0 sm:max-w-sm"
            >
              {!selectedMatchId && <option value="">Select a match</option>}
              {selectedMatchId && !selectedMatch && (
                <option value={selectedMatchId}>Match {selectedMatchId}</option>
              )}
              {matches.map((match) => (
                <option key={match.matchId} value={match.matchId}>
                  {getMatchName(match)} · {match.status}
                </option>
              ))}
            </select>
          </section>
        )}

        {view === 'match' && matchesError && (
          <section className="mb-6 rounded-2xl border border-rose-200 bg-white p-5" role="alert">
            <p className="text-sm text-rose-700">{matchesError}</p>
            <button
              type="button"
              onClick={retryMatches}
              className="mt-3 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Retry match list
            </button>
          </section>
        )}

        {view === 'match' && !matchesLoading && !matchesError && matches.length === 0 && (
          <div className="mb-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center">
            <h2 className="text-base font-semibold text-slate-900">No matches available</h2>
            <p className="mt-1 text-sm text-slate-500">
              Match rankings will appear once matches are available.
            </p>
          </div>
        )}

        {!authLoading && !user && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
            <p>Sign in to view rankings and highlight your position.</p>
            <Link
              to="/login"
              state={{ from: view === 'overall' ? '/leaderboard/overall' : `/leaderboard/${encodeURIComponent(selectedMatchId || id)}` }}
              className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
            >
              Sign in
            </Link>
          </div>
        )}

        {authLoading || leaderboardLoading ? (
          <LeaderboardSkeleton />
        ) : leaderboardError ? (
          <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
            <h2 className="text-base font-bold text-rose-800">Could not load leaderboard</h2>
            <p className="mt-2 text-sm text-rose-700">{leaderboardError}</p>
            <button
              type="button"
              onClick={retryLeaderboard}
              className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Retry
            </button>
          </section>
        ) : !user ? null : entries.length > 0 ? (
          <>
            <LeaderboardPodium entries={entries} />
            <section
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              aria-labelledby="leaderboard-table-heading"
            >
              <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">
                  {view === 'overall' ? 'All matches' : selectedMatch?.status === 'live' ? 'Live match' : 'Match results'}
                </p>
                <h2 id="leaderboard-table-heading" className="mt-1 text-lg font-bold text-slate-950">
                  {view === 'overall' ? 'Overall standings' : selectedMatch ? getMatchName(selectedMatch) : `Match ${selectedMatchId}`}
                </h2>
              </div>
              <LeaderboardTable entries={entries} currentUserId={currentUserId} />
            </section>
          </>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <h2 className="text-base font-semibold text-slate-900">No predictions scored yet</h2>
            <p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-slate-500">
              Rankings appear when players’ predictions have been scored.
            </p>
            {view === 'match' && selectedMatchId && (
              <Link
                to={`/predictions/${encodeURIComponent(selectedMatchId)}`}
                className="mt-4 inline-flex rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Make a prediction
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
