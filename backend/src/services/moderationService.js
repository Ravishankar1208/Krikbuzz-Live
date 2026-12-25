async function moderateMessage(message) {
  const aiService = require('./aiService')
  const result = await aiService.moderateMessage(message)
  if (result.allowed === false) {
    return {
      approved: false,
      allowed: false,
      reason: result.reason || 'Content rejected',
    }
  }
  return {
    approved: true,
    allowed: true,
    reason: null,
  }
}

module.exports = { moderateMessage }
