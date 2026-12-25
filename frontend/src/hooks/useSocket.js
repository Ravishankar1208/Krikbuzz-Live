import { useEffect, useRef, useState } from 'react'
import { createMatchSocket } from '../services/socket.js'

const DEFAULT_CHANNELS = ['match']

function isValidScoreSnapshot(score, matchId, seq) {
  return Boolean(
    score &&
    score.matchId === matchId &&
    Number.isSafeInteger(score.lastBallSeq) &&
    score.lastBallSeq >= seq &&
    Number.isSafeInteger(score.currentInnings) &&
    Number.isSafeInteger(score.currentScore) &&
    score.currentScore >= 0 &&
    Number.isSafeInteger(score.legalBalls) &&
    score.legalBalls >= 0 &&
    Number.isSafeInteger(score.wickets) &&
    score.wickets >= 0 &&
    Number.isFinite(score.overs) &&
    Number.isFinite(score.currentRunRate)
  )
}

export default function useSocket({
  matchId,
  since = 0,
  onBall,
  onCommentary,
  onChatMessage,
  onLeaderboardUpdate,
  onMatchUpdate,
  onOpen,
  enabled = true,
  channels = DEFAULT_CHANNELS,
}) {
  const [status, setStatus] = useState('disconnected')
  const onBallRef = useRef(onBall)
  const onCommentaryRef = useRef(onCommentary)
  const onChatMessageRef = useRef(onChatMessage)
  const onLeaderboardUpdateRef = useRef(onLeaderboardUpdate)
  const onMatchUpdateRef = useRef(onMatchUpdate)
  const onOpenRef = useRef(onOpen)
  const latestSeqRef = useRef(since)
  const matchIdRef = useRef(matchId)

  useEffect(() => {
    onBallRef.current = onBall
  }, [onBall])

  useEffect(() => {
    onCommentaryRef.current = onCommentary
  }, [onCommentary])

  useEffect(() => {
    onChatMessageRef.current = onChatMessage
  }, [onChatMessage])

  useEffect(() => {
    onLeaderboardUpdateRef.current = onLeaderboardUpdate
  }, [onLeaderboardUpdate])

  useEffect(() => {
    onMatchUpdateRef.current = onMatchUpdate
  }, [onMatchUpdate])

  useEffect(() => {
    onOpenRef.current = onOpen
  }, [onOpen])

  useEffect(() => {
    if (matchIdRef.current !== matchId) {
      matchIdRef.current = matchId
      latestSeqRef.current = since
    } else {
      latestSeqRef.current = Math.max(latestSeqRef.current, since)
    }
  }, [matchId, since])

  const channelKey = channels.join(',')

  useEffect(() => {
    if (!enabled || (!matchId && !channels.includes('leaderboard'))) {
      setStatus('disconnected')
      return undefined
    }

    let socket
    let retryTimer
    let retryAttempt = 0
    let hasConnected = false
    let disposed = false

    function connect() {
      if (disposed) return

      setStatus(hasConnected ? 'reconnecting' : 'connecting')
      socket = createMatchSocket(matchId, latestSeqRef.current, channels)

      socket.onopen = () => {
        const reconnected = hasConnected
        hasConnected = true
        retryAttempt = 0
        setStatus('connected')
        onOpenRef.current?.({ reconnected })
      }

      socket.onmessage = (event) => {
        let message
        try {
          message = JSON.parse(event.data)
        } catch (_error) {
          return
        }

        if (message.type === 'chat.message' || message.type === 'chat.moderation') {
          if (message.message?.matchId === matchId) {
            onChatMessageRef.current?.(message.message)
          }
          return
        }
        if (message.type === 'leaderboard.updated') {
          onLeaderboardUpdateRef.current?.(message)
          return
        }
        if (message.type === 'match.update' && message.matchId === matchId) {
          onMatchUpdateRef.current?.(message)
          return
        }

        if (!Number.isSafeInteger(message.seq) || message.seq < 1) return
        if (message.type === 'ball') {
          if (
            message.seq <= latestSeqRef.current ||
            !message.ball ||
            message.ball.matchId !== matchId ||
            message.ball.seq !== message.seq ||
            !Number.isSafeInteger(message.ball.totalRuns) ||
            message.ball.totalRuns < 0
          ) return

          latestSeqRef.current = message.seq
          const score = isValidScoreSnapshot(message.score, matchId, message.seq)
            ? message.score
            : null
          onBallRef.current(message.ball, score)
        } else if (
          message.type === 'commentary' &&
          message.commentary?.seq === message.seq
        ) {
          onCommentaryRef.current?.(message.commentary)
        }
      }

      socket.onerror = () => {
        console.error('[WebSocket] Connection error', {
          matchId: matchId || null,
          channels: channelKey,
        })
        socket.close()
      }

      socket.onclose = (event) => {
        if (disposed) return
        console.warn('[WebSocket] Connection closed', {
          matchId: matchId || null,
          channels: channelKey,
          code: event.code,
        })
        setStatus('reconnecting')
        retryAttempt += 1
        const delay = Math.min(1000 * (2 ** Math.min(retryAttempt - 1, 4)), 15000)
        retryTimer = window.setTimeout(connect, delay)
      }
    }

    connect()
    return () => {
      disposed = true
      window.clearTimeout(retryTimer)
      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close()
      }
    }
  }, [enabled, matchId, channelKey])

  return status
}
