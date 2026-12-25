import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api from '../services/api.js'
import useSocket from '../hooks/useSocket.js'
import { formatMatchDate, formatMatchDateTime } from '../utils/matchDate.js'

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'live', label: 'Live' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
]

function getMatchName(match) {
  return (match.teams || []).map((team) => team.name).filter(Boolean).join(' vs ') ||
    'Match details unavailable'
}

function MatchCard({ match }) {
  const teams = match.teams || []
  const dateValue = match.status === 'upcoming'
    ? match.startingAt
    : (match.completedAt || match.startingAt)

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-blue-700">
            {match.tournament || match.seriesName || 'Cricket match'}
          </p>
          <h2 className="mt-1 text-lg font-bold text-slate-950">{getMatchName(match)}</h2>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${
          match.status === 'live'
            ? 'bg-emerald-50 text-emerald-800'
            : match.status === 'completed'
              ? 'bg-slate-100 text-slate-700'
              : 'bg-blue-50 text-blue-700'
        }`}>
          {match.status === 'live' && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />}
          {match.status === 'live' && match.matchId === 'demo' ? 'live · demo' : match.status}
        </span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {teams.map((team, index) => (
          <div key={team.name || index} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-3">
            {team.logo ? (
              <img src={team.logo} alt="" className="h-9 w-9 rounded-full object-contain" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-700">
                {(team.shortName || team.name || 'TM').slice(0, 3)}
              </span>
            )}
            <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{team.name}</span>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div className="text-sm text-slate-600">
          {match.status === 'live' ? (
            <>
              <p className="font-bold text-slate-900">
                {match.currentScore ?? 0}/{match.wickets ?? 0}
                <span className="ml-2 font-medium text-slate-500">({match.overs ?? 0} ov)</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Innings {match.currentInnings ?? 1} · RR {Number(match.currentRunRate ?? 0).toFixed(2)}
              </p>
            </>
          ) : (
            <p>{match.status === 'upcoming' ? formatMatchDateTime(dateValue) : formatMatchDate(dateValue)}</p>
          )}
          <p className="mt-1 text-xs">
            {[match.format, match.venue].filter(Boolean).join(' · ') || 'Match details pending'}
          </p>
        </div>
        <Link
          to={`/matches/${encodeURIComponent(match.matchId)}`}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          View match
        </Link>
      </div>
    </article>
  )
}

function LiveMatchSubscriptions({ liveMatches, onBall, onMatchUpdate }) {
  const uniqueLiveMatches = useMemo(() => {
    const byId = new Map()
    liveMatches.forEach((match) => {
      if (match.status === 'live' && match.matchId && !byId.has(match.matchId)) {
        byId.set(match.matchId, match)
      }
    })
    return [...byId.values()]
  }, [liveMatches])

  return uniqueLiveMatches.map((match) => (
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

export default function Matches() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [matches, setMatches] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [filterOptions, setFilterOptions] = useState({
    teams: [],
    tournaments: [],
    formats: [],
  })

  const search = searchParams.get('search') || ''
  const status = searchParams.get('status') || ''
  const team = searchParams.get('team') || ''
  const tournament = searchParams.get('tournament') || ''
  const format = searchParams.get('format') || ''
  const date = searchParams.get('date') || ''
  const dateFrom = searchParams.get('dateFrom') || ''
  const dateTo = searchParams.get('dateTo') || ''

  useEffect(() => {
    let active = true
    api.get('/matches/filter-options')
      .then(({ data }) => {
        if (!active) return
        setFilterOptions({
          teams: Array.isArray(data.teams) ? data.teams : [],
          tournaments: Array.isArray(data.tournaments) ? data.tournaments : [],
          formats: Array.isArray(data.formats) ? data.formats : [],
        })
      })
      .catch(() => {
        if (active) setFilterOptions({ teams: [], tournaments: [], formats: [] })
      })
    return () => {
      active = false
    }
  }, [])

  const updateParam = useCallback((name, value) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(name, value)
      else next.delete(name)
      return next
    })
  }, [setSearchParams])

  const filters = useMemo(() => ({
    limit: status === 'live' ? 50 : 12,
    page: 1,
    ...(search ? { search } : {}),
    ...(status ? { status } : {}),
    ...(team ? { team } : {}),
    ...(tournament ? { tournament } : {}),
    ...(format ? { format } : {}),
    ...(date ? { date } : {}),
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  }), [search, status, team, tournament, format, date, dateFrom, dateTo])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadingMore(false)
    setMatches([])
    setError('')
    const timer = window.setTimeout(() => {
      api.get('/matches', { params: filters })
        .then(({ data }) => {
          if (!active) return
          setMatches(Array.isArray(data.matches) ? data.matches : [])
          setHasMore(Boolean(data.pagination?.hasMore))
        })
        .catch((requestError) => {
          if (!active) return
          setError(requestError.response?.data?.message || 'Matches could not be loaded.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [filters])

  useEffect(() => {
    let active = true
    const interval = window.setInterval(() => {
      api.get('/matches', { params: filters })
        .then(({ data }) => {
          if (!active) return
          setMatches(Array.isArray(data.matches) ? data.matches : [])
          setHasMore(Boolean(data.pagination?.hasMore))
          setError('')
        })
        .catch((requestError) => {
          if (!active) return
          setError(requestError.response?.data?.message || 'Matches could not be refreshed.')
        })
    }, 3000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [filters])

  const updateLiveMatch = useCallback((message) => {
    const score = message?.score
    if (!message?.matchId || !score) return
    setMatches((currentMatches) => {
      if (score.status && score.status !== 'live') {
        return currentMatches.filter((match) => match.matchId !== message.matchId)
      }
      return currentMatches.map((match) => (
        match.matchId === message.matchId
          ? { ...match, ...score }
          : match
      ))
    })
  }, [])

  const updateLiveBall = useCallback((_ball, score) => {
    if (!score?.matchId) return
    setMatches((currentMatches) => currentMatches.map((match) => (
      match.matchId === score.matchId &&
      (match.lastBallSeq || 0) <= (score.lastBallSeq || 0)
        ? { ...match, ...score }
        : match
    )))
  }, [])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    const nextPage = Math.ceil(matches.length / 12) + 1
    try {
      const { data } = await api.get('/matches', {
        params: { ...filters, page: nextPage },
      })
      const incoming = Array.isArray(data.matches) ? data.matches : []
      setMatches((current) => {
        const byId = new Map(current.map((match) => [match.matchId, match]))
        incoming.forEach((match) => byId.set(match.matchId, match))
        return [...byId.values()]
      })
      setHasMore(Boolean(data.pagination?.hasMore))
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'More matches could not be loaded.')
    } finally {
      setLoadingMore(false)
    }
  }

  function clearFilters() {
    setLoadingMore(false)
    setMatches([])
    setSearchParams({})
  }

  return (
    <div className="min-h-full bg-slate-50">
      <LiveMatchSubscriptions
        liveMatches={matches}
        onBall={updateLiveBall}
        onMatchUpdate={updateLiveMatch}
      />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Match centre</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">Matches</h1>
        </header>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <label className="xl:col-span-2">
              <span className="sr-only">Search matches</span>
              <input
                type="search"
                value={search}
                onChange={(event) => updateParam('search', event.target.value)}
                placeholder="Search team, match or series"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
              />
            </label>
            <select value={status} onChange={(event) => updateParam('status', event.target.value)} className="rounded-xl border border-slate-300 px-3 py-3 text-sm">
              {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <select value={team} onChange={(event) => updateParam('team', event.target.value)} className="rounded-xl border border-slate-300 px-3 py-3 text-sm">
              <option value="">All teams</option>
              {filterOptions.teams.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <select value={tournament} onChange={(event) => updateParam('tournament', event.target.value)} className="rounded-xl border border-slate-300 px-3 py-3 text-sm">
              <option value="">All series</option>
              {filterOptions.tournaments.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <select value={format} onChange={(event) => updateParam('format', event.target.value)} className="rounded-xl border border-slate-300 px-3 py-3 text-sm">
              <option value="">All formats</option>
              {[...new Set([
                ...['T20', 'ODI', 'Test'].filter((name) => (
                  filterOptions.formats.some((option) => option.toUpperCase().startsWith(name))
                )),
                ...filterOptions.formats,
              ])].map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">
              Date
              <input type="date" value={date} onChange={(event) => updateParam('date', event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              From
              <input type="date" value={dateFrom} onChange={(event) => updateParam('dateFrom', event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              To
              <input type="date" value={dateTo} onChange={(event) => updateParam('dateTo', event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
            </label>
          </div>
          <button type="button" onClick={clearFilters} className="mt-4 text-sm font-semibold text-blue-700 hover:text-blue-900">
            Clear filters
          </button>
        </section>

        {loading ? (
          <p className="mt-6 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-600" role="status">Loading matches…</p>
        ) : error ? (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-white px-6 py-8 text-center" role="alert">
            <p className="text-sm text-rose-700">{error}</p>
            <button type="button" onClick={() => setSearchParams(new URLSearchParams(searchParams))} className="mt-3 text-sm font-semibold text-blue-700">Try again</button>
          </div>
        ) : matches.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <h2 className="text-base font-semibold text-slate-900">No matches found</h2>
            <p className="mt-1 text-sm text-slate-500">Try a different search or clear the filters.</p>
          </div>
        ) : (
          <>
            <div className="mt-6 grid gap-4 lg:grid-cols-2">
              {matches.map((match) => <MatchCard key={match.matchId} match={match} />)}
            </div>
            {hasMore && (
              <div className="mt-6 text-center">
                <button type="button" onClick={loadMore} disabled={loadingMore} className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:border-blue-300 disabled:opacity-60">
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
