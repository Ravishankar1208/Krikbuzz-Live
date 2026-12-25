function getSocketOrigin() {
  const configuredUrl = import.meta.env.VITE_API_URL?.trim()
  if (!configuredUrl) return window.location.origin

  const normalizedUrl = configuredUrl.replace(/\/+$/, '').replace(/\/api$/, '')
  if (normalizedUrl.startsWith('/')) return window.location.origin

  try {
    return new URL(normalizedUrl, window.location.origin).origin
  } catch (_error) {
    return window.location.origin
  }
}

export function createMatchSocket(matchId, since, channels = ['match']) {
  const socketUrl = new URL('/ws', getSocketOrigin())
  socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:'
  if (matchId) socketUrl.searchParams.set('matchId', matchId)
  socketUrl.searchParams.set('since', String(since))
  socketUrl.searchParams.set('channels', channels.join(','))

  return new WebSocket(socketUrl)
}
