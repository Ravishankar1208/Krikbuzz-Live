import { useCallback, useEffect, useState } from 'react'
import useSocket from './useSocket.js'
import api from '../services/api.js'

export default function useLiveMatch(initialMatch, initialBall = null, onDelivery) {
  const [match, setMatch] = useState(initialMatch)
  const [latestBall, setLatestBall] = useState(initialBall)
  const [socketEnabled, setSocketEnabled] = useState(false)

  useEffect(() => {
    if (!initialMatch) return
    setMatch((currentMatch) => (
      !currentMatch ||
      (initialMatch.lastBallSeq || 0) >= (currentMatch.lastBallSeq || 0)
        ? initialMatch
        : currentMatch
    ))
  }, [initialMatch])

  useEffect(() => {
    if (!initialBall) return
    setLatestBall((currentBall) => (
      !currentBall || initialBall.seq >= currentBall.seq
        ? initialBall
        : currentBall
    ))
  }, [initialBall])

  useEffect(() => {
    setSocketEnabled(false)
    if (match?.status !== 'live') return undefined

    const timer = window.setTimeout(() => setSocketEnabled(true), 0)
    return () => window.clearTimeout(timer)
  }, [match?.matchId, match?.status])

  const handleBall = useCallback((ball, scoreSnapshot) => {
    setLatestBall((currentBall) => (
      !currentBall || ball.seq >= currentBall.seq ? ball : currentBall
    ))

    if (
      scoreSnapshot?.matchId === match?.matchId &&
      Number.isSafeInteger(scoreSnapshot.lastBallSeq)
    ) {
      setMatch((currentMatch) => (
        currentMatch && currentMatch.lastBallSeq > scoreSnapshot.lastBallSeq
          ? currentMatch
          : { ...currentMatch, ...scoreSnapshot }
      ))
    }

    onDelivery?.(ball, scoreSnapshot)
  }, [match?.matchId, onDelivery])

  const handleMatchUpdate = useCallback((message) => {
    const scoreSnapshot = message?.score
    if (!scoreSnapshot?.matchId || scoreSnapshot.matchId !== initialMatch?.matchId) return
    setMatch((currentMatch) => (
      currentMatch && Number.isSafeInteger(currentMatch.lastBallSeq) &&
      currentMatch.lastBallSeq > (scoreSnapshot.lastBallSeq || 0)
        ? currentMatch
        : { ...currentMatch, ...scoreSnapshot }
    ))
  }, [initialMatch?.matchId])

  useEffect(() => {
    if (!initialMatch?.matchId || match?.status !== 'live') return undefined
    const interval = window.setInterval(() => {
      api.get(`/matches/${encodeURIComponent(initialMatch.matchId)}`)
        .then(({ data }) => {
          if (!data?.match) return
          setMatch((currentMatch) => (
            currentMatch && (currentMatch.lastBallSeq || 0) > (data.match.lastBallSeq || 0)
              ? currentMatch
              : { ...currentMatch, ...data.match }
          ))
        })
        .catch(() => {})
    }, 1000)
    return () => window.clearInterval(interval)
  }, [initialMatch?.matchId, match?.status])

  const initialSeq = Math.min(
    initialMatch?.lastBallSeq || 0,
    initialBall?.seq || initialMatch?.lastBallSeq || 0
  )
  const connectionStatus = useSocket({
    matchId: initialMatch?.matchId,
    since: Math.max(0, initialSeq - 1),
    onBall: handleBall,
    onMatchUpdate: handleMatchUpdate,
    enabled: socketEnabled,
  })

  return { match, latestBall, connectionStatus }
}
