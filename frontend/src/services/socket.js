export function createMatchSocket(matchId, since, channels = ['match']) {
  const socketUrl = new URL('/ws', window.location.origin)
  socketUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  if (matchId) socketUrl.searchParams.set('matchId', matchId)
  socketUrl.searchParams.set('since', String(since))
  socketUrl.searchParams.set('channels', channels.join(','))

  return new WebSocket(socketUrl)
}
