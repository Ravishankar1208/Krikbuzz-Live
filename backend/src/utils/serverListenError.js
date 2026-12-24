function getServerListenErrorMessage(error) {
  if (error && error.code === 'EADDRINUSE') {
    return 'Port 5000 is already in use. Stop the existing backend process before starting another instance.'
  }
  return `Unable to start the backend server: ${error?.message || 'Unknown server error'}`
}

module.exports = { getServerListenErrorMessage }
