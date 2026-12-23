const apiBaseUrl = import.meta.env.VITE_API_URL || '/api'

export function createMatchSocket(matchId, since) {
  const apiUrl = new URL(apiBaseUrl, window.location.origin)
  const socketUrl = new URL('/ws', apiUrl.origin)
  socketUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
  socketUrl.searchParams.set('matchId', matchId)
  socketUrl.searchParams.set('since', String(since))

  return new WebSocket(socketUrl)
}
