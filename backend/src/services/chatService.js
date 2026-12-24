const mongoose = require('mongoose')
const ChatMessage = require('../models/Message')
const Match = require('../models/Match')
const { moderateMessage } = require('./moderationService')

const MAX_MESSAGE_LENGTH = 500
const DEFAULT_PAGE_SIZE = 30
const MAX_PAGE_SIZE = 50
const INVISIBLE_CHARACTERS = /[\u200B-\u200D\uFEFF]/g
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const LINK_PATTERN = /\b(?:https?:\/\/|www\.|javascript\s*:|data\s*:)/i
const ABUSE_PATTERNS = [
  /\b(?:fuck(?:ing)?|shit|bitch|asshole|idiot|moron)\b/i,
  /\b(?:i(?:'ll| will) kill you|kill you|i(?:'ll| will) hurt you|i(?:'m| am) going to hurt you)\b/i,
]
const REPETITIVE_SPAM_PATTERN = /(?:\b(\w+)(?:\s+\1){4,}\b|(\S)\2{12,})/i

class ChatError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.name = 'ChatError'
    this.statusCode = statusCode
  }
}

function normalizeMessage(value) {
  if (typeof value !== 'string') {
    throw new ChatError(400, 'Message must be a string.')
  }

  const message = value
    .normalize('NFKC')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(CONTROL_CHARACTERS, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!message) {
    throw new ChatError(400, 'Message cannot be empty.')
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new ChatError(400, `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`)
  }
  if (/[<>]/.test(message)) {
    throw new ChatError(400, 'HTML and markup are not allowed in chat messages.')
  }
  if (LINK_PATTERN.test(message)) {
    throw new ChatError(400, 'Links are not allowed in chat messages.')
  }

  return message
}

function getModerationStatus(message) {
  return ABUSE_PATTERNS.some((pattern) => pattern.test(message)) ||
    REPETITIVE_SPAM_PATTERN.test(message)
    ? 'flagged'
    : 'approved'
}

function serializeMessage(message) {
  const source = typeof message.toObject === 'function' ? message.toObject() : message
  return {
    _id: String(source._id),
    matchId: source.matchId,
    userId: String(source.userId),
    username: source.username,
    message: source.message,
    moderationStatus: source.moderationStatus,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    deletedAt: source.deletedAt || null,
    moderatedBy: source.moderatedBy ? String(source.moderatedBy) : null,
  }
}

function validateMatchId(matchId) {
  if (typeof matchId !== 'string' || !matchId.trim() || matchId.trim() !== matchId) {
    throw new ChatError(400, 'A valid matchId is required.')
  }
  return matchId
}

function validateUser(user) {
  if (!user || !user._id) {
    throw new ChatError(401, 'Authentication required.')
  }
}

function ensureCanChat(user) {
  if (user.chatBlocked) {
    throw new ChatError(403, 'Your account is currently blocked from chatting.')
  }
}

async function ensureMatchExists(matchId) {
  if (!await Match.exists({ matchId })) {
    throw new ChatError(404, 'Match not found.')
  }
}

function validateClientMessageId(clientMessageId) {
  if (
    typeof clientMessageId !== 'string' ||
    clientMessageId.length === 0 ||
    clientMessageId.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(clientMessageId)
  ) {
    throw new ChatError(400, 'A valid Idempotency-Key with 1-128 safe characters is required.')
  }
  return clientMessageId
}

async function findExistingSubmission({ matchId, userId, clientMessageId }) {
  return ChatMessage.findOne({ matchId, userId, clientMessageId }).lean()
}

async function createMessage({ matchId, user, message: rawMessage, clientMessageId }) {
  const normalizedMatchId = validateMatchId(matchId)
  validateUser(user)
  ensureCanChat(user)
  const normalizedMessage = normalizeMessage(rawMessage)
  const idempotencyKey = validateClientMessageId(clientMessageId)

  await ensureMatchExists(normalizedMatchId)
  const moderation = await moderateMessage(normalizedMessage)
  if (moderation.approved === false || moderation.allowed === false) {
    throw new ChatError(422, moderation.reason || 'Message was rejected by the moderation service.')
  }

  const existing = await findExistingSubmission({
    matchId: normalizedMatchId,
    userId: user._id,
    clientMessageId: idempotencyKey,
  })
  if (existing) {
    return { message: serializeMessage(existing), duplicate: true }
  }

  const recentDuplicate = await ChatMessage.exists({
    matchId: normalizedMatchId,
    userId: user._id,
    message: normalizedMessage,
    moderationStatus: { $in: ['approved', 'flagged'] },
    createdAt: { $gte: new Date(Date.now() - 10_000) },
  })
  if (recentDuplicate) {
    throw new ChatError(409, 'Repeated identical messages are not allowed.')
  }

  try {
    const savedMessage = await ChatMessage.create({
      matchId: normalizedMatchId,
      userId: user._id,
      username: user.name,
      message: normalizedMessage,
      clientMessageId: idempotencyKey,
      moderationStatus: getModerationStatus(normalizedMessage),
    })
    return { message: serializeMessage(savedMessage), duplicate: false }
  } catch (error) {
    if (error.code !== 11000 || !idempotencyKey) throw error

    const duplicated = await findExistingSubmission({
      matchId: normalizedMatchId,
      userId: user._id,
      clientMessageId: idempotencyKey,
    })
    if (!duplicated) throw error
    return { message: serializeMessage(duplicated), duplicate: true }
  }
}

function buildVisibilityFilter(user) {
  if (user.role === 'admin') {
    return { moderationStatus: { $in: ['approved', 'flagged', 'removed'] } }
  }
  return {
    $or: [
      { moderationStatus: { $in: ['approved', 'removed'] } },
      { userId: user._id, moderationStatus: 'flagged' },
    ],
  }
}

async function getCursorMessage(matchId, cursor) {
  if (!mongoose.Types.ObjectId.isValid(cursor)) {
    throw new ChatError(400, 'The message cursor is invalid.')
  }
  const record = await ChatMessage.findOne({ _id: cursor, matchId })
    .select('_id createdAt')
    .lean()
  if (!record) {
    throw new ChatError(400, 'The message cursor is no longer available.')
  }
  return record
}

async function listMessages({ matchId, user, limit = DEFAULT_PAGE_SIZE, before, after }) {
  const normalizedMatchId = validateMatchId(matchId)
  validateUser(user)
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new ChatError(400, `limit must be between 1 and ${MAX_PAGE_SIZE}.`)
  }
  if (before && after) {
    throw new ChatError(400, 'Use either before or after, not both.')
  }
  await ensureMatchExists(normalizedMatchId)

  const clauses = [
    { matchId: normalizedMatchId },
    buildVisibilityFilter(user),
  ]
  let direction = 'latest'
  let cursorRecord = null
  if (before || after) {
    direction = before ? 'before' : 'after'
    cursorRecord = await getCursorMessage(normalizedMatchId, before || after)
    const comparison = direction === 'before' ? '$lt' : '$gt'
    clauses.push({
      $or: [
        { createdAt: { [comparison]: cursorRecord.createdAt } },
        { createdAt: cursorRecord.createdAt, _id: { [comparison]: cursorRecord._id } },
      ],
    })
  }

  const descending = direction !== 'after'
  const records = await ChatMessage.find({ $and: clauses })
    .sort({ createdAt: descending ? -1 : 1, _id: descending ? -1 : 1 })
    .limit(limit + 1)
    .lean()
  const hasMore = records.length > limit
  const page = records.slice(0, limit)
  if (descending) page.reverse()
  const messages = page.map(serializeMessage)

  return {
    messages,
    hasMore,
    nextCursor: hasMore && messages.length
      ? direction === 'after'
        ? messages[messages.length - 1]._id
        : messages[0]._id
      : null,
    latestCursor: messages.length ? messages[messages.length - 1]._id : null,
  }
}

async function deleteMessage({ messageId, user }) {
  validateUser(user)
  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new ChatError(400, 'A valid messageId is required.')
  }

  const record = await ChatMessage.findById(messageId)
  if (!record) throw new ChatError(404, 'Message not found.')

  const isOwner = String(record.userId) === String(user._id)
  const isAdmin = user.role === 'admin'
  if (!isOwner && !isAdmin) {
    throw new ChatError(403, 'You are not allowed to remove this message.')
  }
  if (record.moderationStatus === 'removed') {
    return serializeMessage(record)
  }

  const updated = await ChatMessage.findByIdAndUpdate(
    messageId,
    {
      $set: {
        message: 'Message removed.',
        moderationStatus: 'removed',
        deletedAt: new Date(),
        moderatedBy: isAdmin ? user._id : null,
      },
    },
    { new: true, runValidators: true }
  )

  if (!updated) throw new ChatError(404, 'Message not found.')
  return serializeMessage(updated)
}

module.exports = {
  ChatError,
  DEFAULT_PAGE_SIZE,
  MAX_MESSAGE_LENGTH,
  createMessage,
  deleteMessage,
  listMessages,
  serializeMessage,
}
