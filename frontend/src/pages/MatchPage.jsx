import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import api from '../services/api.js'
import useSocket from '../hooks/useSocket.js'
import BallByBall from '../components/match/BallByBall.jsx'
import Commentary from '../components/match/Commentary.jsx'
import MatchInfo from '../components/match/MatchInfo.jsx'
import Scoreboard from '../components/match/Scoreboard.jsx'
import LiveChat from '../components/chat/LiveChat.jsx'

const MATCH_SOCKET_CHANNELS = ['match', 'chat']

function mergeCommentaryEntries(currentEntries, incomingEntries) {
  const entriesBySeq = new Map(currentEntries.map((entry) => [entry.seq, entry]))
  for (const entry of incomingEntries) {
    if (Number.isSafeInteger(entry.seq)) {
      const currentEntry = entriesBySeq.get(entry.seq)
      if (currentEntry?.status === 'ready' && entry.status !== 'ready') continue
      entriesBySeq.set(entry.seq, { ...currentEntry, ...entry })
    }
  }
  return Array.from(entriesBySeq.values()).sort((left, right) => left.seq - right.seq)
}

export default function MatchPage() {
  const { id } = useParams()
  const [match, setMatch] = useState(null)
  const [balls, setBalls] = useState([])
  const [commentaryEntries, setCommentaryEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scoreError, setScoreError] = useState('')
  const [commentaryError, setCommentaryError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedInnings, setSelectedInnings] = useState(null)
  const chatHandlersRef = useRef(null)
  const latestSeq = balls.reduce((latest, ball) => Math.max(latest, ball.seq || 0), 0)

  useEffect(() => {
    if (!match) return
    const innings = (match.inningsScores || [])
      .map((item) => item.innings)
      .filter(Number.isInteger)
      .sort((left, right) => left - right)
    if (match.status === 'live' && Number.isInteger(match.currentInnings)) {
      setSelectedInnings(match.currentInnings)
      return
    }
    if (innings.length === 0) {
      setSelectedInnings(null)
      return
    }
    setSelectedInnings((current) => (
      innings.includes(current)
        ? current
        : (match.status === 'live' && Number.isInteger(match.currentInnings)
          ? match.currentInnings
          : innings.at(-1))
    ))
  }, [match])

  useEffect(() => {
    let active = true
    const controller = new AbortController()

    async function loadMatch() {
      setLoading(true)
      setError('')
      setScoreError('')
      setCommentaryError('')
      setMatch(null)
      setBalls([])
      setCommentaryEntries([])

      try {
        const [matchResult, ballsResult, commentaryResult] = await Promise.allSettled([
          api.get(`/matches/${encodeURIComponent(id)}`, {
            signal: controller.signal,
          }),
          api.get(`/matches/${encodeURIComponent(id)}/balls`, {
            params: { since: 0 },
            signal: controller.signal,
          }),
          api.get(`/matches/${encodeURIComponent(id)}/commentary`, {
            signal: controller.signal,
          }),
        ])
        if (matchResult.status === 'rejected') throw matchResult.reason
        if (ballsResult.status === 'rejected') throw ballsResult.reason

        const matchResponse = matchResult.value
        const ballsResponse = ballsResult.value
        const matchRecord = matchResponse.data.match
        const allInitialBalls = ballsResponse.data.balls || []
        const initialBalls = allInitialBalls.filter((ball) =>
          !Number.isSafeInteger(matchRecord.cycleNumber) ||
          !Number.isSafeInteger(ball.cycleNumber) ||
          ball.cycleNumber === matchRecord.cycleNumber
        )
        const initialCommentary = commentaryResult.status === 'fulfilled'
          ? (commentaryResult.value.data.commentary || []).filter((entry) =>
              !Number.isSafeInteger(matchRecord.cycleStartSeq) ||
              entry.seq >= matchRecord.cycleStartSeq
            )
          : []

        if (active) {
          setMatch(matchRecord)
          setBalls(initialBalls.sort((left, right) => left.seq - right.seq))
          setCommentaryEntries(initialCommentary.sort((left, right) => left.seq - right.seq))
          if (commentaryResult.status === 'rejected') {
            setCommentaryError(
              commentaryResult.reason.response?.data?.message ||
              'Commentary could not be loaded.'
            )
          }
        }
      } catch (requestError) {
        if (active) {
          if (requestError.response?.data?.message) {
            setError(requestError.response.data.message)
          } else if (requestError.code === 'ECONNABORTED') {
            setError('The backend is taking too long to respond. Please retry.')
          } else if (!requestError.response) {
            setError('Unable to reach the match service. It may be starting up; please retry.')
          } else {
            setError('Unable to load this match.')
          }
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadMatch()
    return () => {
      active = false
      controller.abort()
    }
  }, [id, reloadKey])

  const refreshMatch = useCallback(() => {
    api.get(`/matches/${encodeURIComponent(id)}`)
      .then(({ data }) => {
        if (data.match) {
          setMatch((currentMatch) => {
            const cycleChanged = currentMatch &&
              Number.isSafeInteger(currentMatch.cycleNumber) &&
              Number.isSafeInteger(data.match.cycleNumber) &&
              data.match.cycleNumber > currentMatch.cycleNumber
            if (cycleChanged) {
              setBalls([])
              setCommentaryEntries([])
              setSelectedInnings(data.match.currentInnings || 1)
            }
            return currentMatch && currentMatch.lastBallSeq > data.match.lastBallSeq
              ? currentMatch
              : data.match
          })
          setScoreError('')
        }
      })
      .catch((requestError) => {
        setScoreError(
          requestError.response?.data?.message ||
          'A new delivery arrived, but the latest score could not be refreshed.'
        )
      })
  }, [id])

  const refreshCommentary = useCallback(() => {
    api.get(`/matches/${encodeURIComponent(id)}/commentary`)
      .then(({ data }) => {
        const cycleStartSeq = match?.cycleStartSeq || 1
        setCommentaryEntries((currentEntries) => (
          mergeCommentaryEntries(
            currentEntries,
            (data.commentary || []).filter((entry) =>
              entry.seq >= cycleStartSeq
            )
          )
        ))
        setCommentaryError('')
      })
      .catch((requestError) => {
        setCommentaryError(
          requestError.response?.data?.message ||
          'Commentary could not be refreshed.'
        )
      })
  }, [id, match?.cycleStartSeq])

  const refreshBalls = useCallback((since = 0) => {
    api.get(`/matches/${encodeURIComponent(id)}/balls`, {
      params: { since },
    })
      .then(({ data }) => {
        const incomingBalls = Array.isArray(data.balls) ? data.balls : []
        if (incomingBalls.length === 0) return
        const cycleNumber = match?.cycleNumber
        const currentCycleBalls = incomingBalls.filter((ball) =>
          !Number.isSafeInteger(cycleNumber) ||
          !Number.isSafeInteger(ball.cycleNumber) ||
          ball.cycleNumber === cycleNumber
        )
        if (currentCycleBalls.length === 0) return
        setBalls((currentBalls) => {
          const ballsBySeq = new Map(currentBalls.map((ball) => [ball.seq, ball]))
          currentCycleBalls.forEach((ball) => ballsBySeq.set(ball.seq, ball))
          return [...ballsBySeq.values()].sort((left, right) => left.seq - right.seq)
        })
        setScoreError('')
      })
      .catch((requestError) => {
        setScoreError(
          requestError.response?.data?.message ||
          'New delivery updates could not be loaded.'
        )
      })
  }, [id, match?.cycleNumber])

  useEffect(() => {
    if (match?.status !== 'live') return undefined
    const interval = window.setInterval(() => {
      refreshMatch()
      refreshBalls(latestSeq)
      refreshCommentary()
    }, 1000)
    return () => window.clearInterval(interval)
  }, [match?.status, latestSeq, refreshMatch, refreshBalls, refreshCommentary])

  const handleBall = useCallback((ball, scoreSnapshot) => {
    if (
      Number.isSafeInteger(match?.cycleNumber) &&
      Number.isSafeInteger(ball.cycleNumber) &&
      ball.cycleNumber !== match.cycleNumber
    ) {
      return
    }
    if (
      scoreSnapshot &&
      Number.isSafeInteger(match?.cycleNumber) &&
      Number.isSafeInteger(scoreSnapshot.cycleNumber) &&
      scoreSnapshot.cycleNumber !== match.cycleNumber
    ) {
      setBalls([])
      setCommentaryEntries([])
      setSelectedInnings(scoreSnapshot.currentInnings || 1)
      setMatch((currentMatch) => ({ ...currentMatch, ...scoreSnapshot }))
      return
    }
    setBalls((currentBalls) => {
      if (currentBalls.some((currentBall) => currentBall.seq === ball.seq)) {
        return currentBalls
      }
      return [...currentBalls, ball].sort((left, right) => left.seq - right.seq)
    })

    setCommentaryEntries((currentEntries) => mergeCommentaryEntries(
      currentEntries,
      [{
        matchId: id,
        seq: ball.seq,
        innings: ball.innings,
        overNumber: ball.overNumber,
        ballNumber: ball.ballNumber,
        status: 'pending',
        text: null,
      }]
    ))

    if (scoreSnapshot?.matchId === id && scoreSnapshot.lastBallSeq >= ball.seq) {
      setMatch((currentMatch) => (
        currentMatch && currentMatch.lastBallSeq > scoreSnapshot.lastBallSeq
          ? currentMatch
          : { ...currentMatch, ...scoreSnapshot }
      ))
      setScoreError('')
    }
  }, [id, match?.cycleNumber])

  const handleCommentary = useCallback((commentary) => {
    setCommentaryEntries((currentEntries) => (
      mergeCommentaryEntries(currentEntries, [commentary])
    ))
  }, [])

  const handleSocketOpen = useCallback(() => {
    refreshMatch()
    refreshCommentary()
    chatHandlersRef.current?.onOpen?.()
  }, [refreshCommentary, refreshMatch])

  const handleMatchUpdate = useCallback((message) => {
    if (message?.matchId === id) refreshMatch()
  }, [id, refreshMatch])

  const handleChatMessage = useCallback((message) => {
    chatHandlersRef.current?.onMessage?.(message)
  }, [])

  const registerChatSocketHandlers = useCallback((handlers) => {
    chatHandlersRef.current = handlers
    return () => {
      if (chatHandlersRef.current === handlers) chatHandlersRef.current = null
    }
  }, [])

  const connectionStatus = useSocket({
    matchId: id,
    since: latestSeq,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChatMessage: handleChatMessage,
    onMatchUpdate: handleMatchUpdate,
    onOpen: handleSocketOpen,
    channels: MATCH_SOCKET_CHANNELS,
    enabled: Boolean(match) && match.matchId === id && !loading,
  })

  const statusStyle = connectionStatus === 'connected'
    ? 'bg-emerald-50 text-emerald-800'
    : connectionStatus === 'reconnecting'
      ? 'bg-amber-50 text-amber-800'
      : 'bg-slate-100 text-slate-600'
  const inningsBalls = selectedInnings == null
    ? balls
    : balls.filter((ball) => ball.innings === selectedInnings)

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#2563EB]">
              Matches <span className="px-1 text-slate-400">/</span> Match centre
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              {match?.teams?.map((team) => team.name).join(' vs ') || 'Match Centre'}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Live score, ball-by-ball timeline, and match updates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {match && (
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${statusStyle}`}>
                <span className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'connected'
                    ? 'bg-[#16A34A]'
                    : connectionStatus === 'reconnecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`} />
                Updates {connectionStatus}
              </span>
            )}
            {match && (
              <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                match.status === 'live'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-slate-200 text-slate-700'
              }`}>
                {match.status}
              </span>
            )}
            <Link
              to="/"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
            >
              Home
            </Link>
            {match && (
              <Link
                to={`/ask/${encodeURIComponent(match.matchId)}`}
                className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:border-blue-300 hover:text-blue-900"
              >
                Ask Match
              </Link>
            )}
            {match?.status === 'live' && (
              <Link
                to={`/predictions/${encodeURIComponent(match.matchId)}`}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition hover:border-emerald-300 hover:text-emerald-900"
              >
                Predict over
              </Link>
            )}
          </div>
        </header>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center" role="status">
            <p className="text-sm font-medium text-slate-600">Loading match centre…</p>
          </div>
        ) : error ? (
          <section className="rounded-2xl border border-rose-200 bg-white p-6 text-center" role="alert">
            <h2 className="text-lg font-bold text-slate-900">Unable to load match</h2>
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
            {scoreError && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
                {scoreError}
              </p>
            )}
            <Scoreboard
              score={match}
              latestBall={inningsBalls.at(-1)}
              balls={inningsBalls}
              selectedInnings={selectedInnings}
              onSelectInnings={setSelectedInnings}
            />
            <MatchInfo match={match} />
            <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
              <BallByBall events={inningsBalls} />
              <Commentary entries={commentaryEntries} error={commentaryError} />
            </div>
            <LiveChat
              key={id}
              matchId={id}
              matchName={match.teams?.map((team) => team.name).join(' vs ') || 'Live match'}
              connectionStatus={connectionStatus}
              registerSocketHandlers={registerChatSocketHandlers}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
