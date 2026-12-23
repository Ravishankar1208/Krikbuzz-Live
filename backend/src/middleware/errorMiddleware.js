function errorMiddleware(error, _req, res, _next) {
  console.error(`Request failed: ${error.name || 'Error'}`)
  return res.status(error.statusCode || 500).json({
    message: error.statusCode && error.expose
      ? error.message
      : 'Internal server error'
  })
}

module.exports = errorMiddleware
