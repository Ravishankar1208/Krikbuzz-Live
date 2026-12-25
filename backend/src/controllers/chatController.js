const {
  ChatError,
  createMessage,
  deleteMessage,
  listMessages,
} = require('../services/chatService')
const { publishChatMessage } = require('../sockets/matchSocket')
const { randomUUID } = require('node:crypto')

function handleChatError(error, res, next) {
  if (error instanceof ChatError || Number.isInteger(error.statusCode)) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    })
  }
  return next(error)
}

function parsePageSize(value) {
  if (value == null) return undefined
  if (!/^\d+$/.test(value)) return NaN
  return Number(value)
}

async function getMessages(req, res, next) {
  try {
    const result = await listMessages({
      matchId: req.params.matchId,
      user: req.user,
      limit: parsePageSize(req.query.limit),
      before: req.query.before,
      after: req.query.after,
    })
    return res.status(200).json({ success: true, ...result })
  } catch (error) {
    return handleChatError(error, res, next)
  }
}

async function createChatMessage(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ success: false, message: 'A message object is required.' })
  }

  try {
    const result = await createMessage({
      matchId: req.params.matchId || req.params.id,
      user: req.user,
      message: req.body.text ?? req.body.message,
      clientMessageId: req.get('Idempotency-Key') ||
        (req.params.id ? randomUUID() : undefined),
    })
    if (!result.duplicate) {
      publishChatMessage(result.message)
    }
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      duplicate: result.duplicate,
      message: result.message,
    })
  } catch (error) {
    return handleChatError(error, res, next)
  }
}

async function removeChatMessage(req, res, next) {
  try {
    const message = await deleteMessage({
      messageId: req.params.messageId,
      user: req.user,
    })
    publishChatMessage(message, 'chat.moderation')
    return res.status(200).json({ success: true, message })
  } catch (error) {
    return handleChatError(error, res, next)
  }
}

module.exports = {
  createChatMessage,
  getMessages,
  removeChatMessage,
}
