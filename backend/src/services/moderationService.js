const { moderateMessage: moderateWithAI } = require('./aiService')

async function moderateMessage(message) {
  const result = await moderateWithAI(message)
  return {
    approved: result.allowed,
    allowed: result.allowed,
    reason: result.reason,
  }
}

module.exports = { moderateMessage }
