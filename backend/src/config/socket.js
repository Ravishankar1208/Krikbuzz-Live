const { WebSocketServer } = require('ws')
const {
  handleMatchConnection,
  validateMatchConnection,
} = require('../sockets/matchSocket')

function rejectUpgrade(socket, statusCode, message) {
  if (socket.destroyed) return

  const statusText = {
    400: 'Bad Request',
    401: 'Unauthorized',
    404: 'Not Found',
    500: 'Internal Server Error',
  }[statusCode] || 'Internal Server Error'
  const body = JSON.stringify({ message })

  socket.end(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Connection: close\r\n' +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
      body
  )
}

function configureWebSocketServer(server) {
  const websocketServer = new WebSocketServer({ noServer: true })

  server.on('upgrade', (request, socket, head) => {
    void (async () => {
      try {
        const connection = await validateMatchConnection(request.url, request.headers)
        if (socket.destroyed) return

        websocketServer.handleUpgrade(request, socket, head, (client) => {
          handleMatchConnection(client, connection)
        })
      } catch (error) {
        const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500
        const message = statusCode < 500
          ? error.message
          : 'Unable to establish WebSocket connection.'

        if (statusCode === 500) {
          console.error(`[WebSocket] connection failed: ${error.name || 'Error'}`)
        }

        rejectUpgrade(socket, statusCode, message)
      }
    })()
  })

  server.on('close', () => websocketServer.close())
  return websocketServer
}

module.exports = configureWebSocketServer
