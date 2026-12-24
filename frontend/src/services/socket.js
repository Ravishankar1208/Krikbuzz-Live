const apiBaseUrl = import.meta.env.VITE_API_URL || '/api'

export function createMatchSocket(matchId, since, channels = ['match']) {
  const apiUrl = new URL(apiBaseUrl, window.location.origin)
  const socketUrl = new URL('/ws', apiUrl.origin)
  socketUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
  if (matchId) socketUrl.searchParams.set('matchId', matchId)
  socketUrl.searchParams.set('since', String(since))
  socketUrl.searchParams.set('channels', channels.join(','))

  return new WebSocket(socketUrl)
}
