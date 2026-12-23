import { useCallback, useEffect, useState } from 'react'
import useSocket from './useSocket.js'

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
      scoreSnapshot?.matchId === initialMatch?.matchId &&
      Number.isSafeInteger(scoreSnapshot.lastBallSeq)
    ) {
      setMatch((currentMatch) => (
        currentMatch && currentMatch.lastBallSeq > scoreSnapshot.lastBallSeq
          ? currentMatch
          : { ...currentMatch, ...scoreSnapshot }
      ))
    }

    onDelivery?.(ball, scoreSnapshot)
  }, [initialMatch?.matchId, onDelivery])

  const initialSeq = Math.min(
    initialMatch?.lastBallSeq || 0,
    initialBall?.seq || initialMatch?.lastBallSeq || 0
  )
  const connectionStatus = useSocket({
    matchId: initialMatch?.matchId,
    since: Math.max(0, initialSeq - 1),
    onBall: handleBall,
    enabled: socketEnabled,
  })

  return { match, latestBall, connectionStatus }
}
