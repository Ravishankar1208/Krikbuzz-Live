const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const jwt = require('jsonwebtoken')
const cookieSignature = require('cookie-signature')
const mongoose = require('mongoose')
const WebSocket = require('ws')
const app = require('../src/app')
const ChatMessage = require('../src/models/Message')
const Match = require('../src/models/Match')
const User = require('../src/models/User')
const configureWebSocketServer = require('../src/config/socket')
const matchSocket = require('../src/sockets/matchSocket')
const chatService = require('../src/services/chatService')
const { COOKIE_NAME } = require('../src/utils/generateToken')

const originalJwtSecret = process.env.JWT_SECRET
const originalCookieSecret = process.env.COOKIE_SECRET
const originalAiApiKey = process.env.AI_API_KEY
delete process.env.AI_API_KEY
process.env.JWT_SECRET = 'chat-test-secret-that-is-at-least-thirty-two-characters'
process.env.COOKIE_SECRET = 'chat-cookie-secret-that-is-at-least-thirty-two-characters'
test.after(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET
  else process.env.JWT_SECRET = originalJwtSecret
  if (originalCookieSecret === undefined) delete process.env.COOKIE_SECRET
  else process.env.COOKIE_SECRET = originalCookieSecret
  if (originalAiApiKey === undefined) delete process.env.AI_API_KEY
  else process.env.AI_API_KEY = originalAiApiKey
})

function stub(context, target, key, implementation) {
  const original = target[key]
  target[key] = implementation
  context.after(() => {
    target[key] = original
  })
}

function query(value) {
  return {
    select() { return this },
    async lean() { return value },
  }
}

function userQuery(value) {
  const result = {
    select() { return this },
    lean: async () => value,
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject)
    },
  }
  return result
}

function makeUser({ role = 'user', chatBlocked = false } = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    name: role === 'admin' ? 'Match Moderator' : 'Cricket Fan',
    role,
    isEmailVerified: true,
    chatBlocked,
  }
}

async function setupApi(context, users = [makeUser()], { withWebSocket = false } = {}) {
  const usersById = new Map(users.map((user) => [String(user._id), user]))
  const server = http.createServer(app)
  if (withWebSocket) configureWebSocketServer(server)
  const originalUserFindById = User.findById
  const originalMatchExists = Match.exists
  User.findById = (id) => userQuery(usersById.get(String(id)) || null)
  Match.exists = async ({ matchId }) => (
    matchId === 'demo' ? { _id: 'demo-match' } : null
  )

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
    User.findById = originalUserFindById
    Match.exists = originalMatchExists
  })

  async function request({ user = users[0], method = 'POST', path, body, headers = {} }) {
    const requestHeaders = { connection: 'close', ...headers }
    if (user) {
      requestHeaders.authorization = `Bearer ${jwt.sign(
        { sub: String(user._id) },
        process.env.JWT_SECRET
      )}`
    }
    let requestBody
    if (body !== undefined) {
      requestBody = JSON.stringify(body)
      requestHeaders['content-type'] = 'application/json'
      requestHeaders['content-length'] = Buffer.byteLength(requestBody)
    }

    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path,
        method,
        headers: requestHeaders,
      }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({
          status: res.statusCode,
          body: JSON.parse(Buffer.concat(chunks).toString()),
        }))
      })
      req.on('error', reject)
      if (requestBody) req.write(requestBody)
      req.end()
    })
  }

  return { request, users, server }
}

function installMessageStore(context, records = []) {
  const originalCreate = ChatMessage.create
  const originalExists = ChatMessage.exists
  const originalFindOne = ChatMessage.findOne
  const created = records

  ChatMessage.findOne = (filter) => query(created.find((record) => (
    String(record.matchId) === String(filter.matchId) &&
    String(record.userId) === String(filter.userId) &&
    record.clientMessageId === filter.clientMessageId
  )) || null)
  ChatMessage.exists = async (filter) => created.some((record) => (
    String(record.matchId) === String(filter.matchId) &&
    String(record.userId) === String(filter.userId) &&
    record.message === filter.message &&
    ['approved', 'flagged'].includes(record.moderationStatus) &&
    record.createdAt >= filter.createdAt.$gte
  ))
  ChatMessage.create = async (data) => {
    const record = {
      ...data,
      _id: new mongoose.Types.ObjectId(),
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      moderatedBy: null,
    }
    created.push(record)
    return record
  }

  context.after(() => {
    ChatMessage.create = originalCreate
    ChatMessage.exists = originalExists
    ChatMessage.findOne = originalFindOne
  })
  return created
}

test('ChatMessage has match chronology and idempotency indexes', () => {
  const indexes = ChatMessage.schema.indexes()
  assert.ok(indexes.some(([keys]) => (
    keys.matchId === 1 &&
    keys.moderationStatus === 1 &&
    keys.createdAt === -1 &&
    keys._id === -1
  )))
  assert.ok(indexes.some(([keys]) => (
    keys.matchId === 1 && keys.userId === 1 && keys.createdAt === -1
  )))
  assert.ok(indexes.some(([keys, options]) => (
    keys.matchId === 1 &&
    keys.userId === 1 &&
    keys.clientMessageId === 1 &&
    options.unique &&
    options.partialFilterExpression.clientMessageId.$type === 'string'
  )))
})

test('authenticated message submission persists server identity and handles retries idempotently', async (context) => {
  const { request, users } = await setupApi(context)
  const records = installMessageStore(context)
  const options = {
    path: '/api/chat/demo/messages',
    body: { message: '  Hello cricket fans  ', username: 'Spoofed', userId: 'spoofed' },
    headers: { 'Idempotency-Key': 'browser-send-1' },
  }

  const first = await request(options)
  const retry = await request(options)

  assert.equal(first.status, 201)
  assert.equal(first.body.message.username, users[0].name)
  assert.equal(first.body.message.userId, String(users[0]._id))
  assert.equal(first.body.message.message, 'Hello cricket fans')
  assert.equal(retry.status, 200)
  assert.equal(retry.body.duplicate, true)
  assert.equal(records.length, 1)
})

test('rejects unauthenticated chat message creation', async (context) => {
  const { request } = await setupApi(context)
  const response = await request({
    user: null,
    path: '/api/chat/demo/messages',
    body: { message: 'Hello' },
  })
  assert.equal(response.status, 401)
  assert.equal(response.body.message, 'Authentication required')
})

test('validates empty, oversized, markup, and linked messages', async (context) => {
  const { request } = await setupApi(context)
  installMessageStore(context)
  const invalidMessages = [
    { message: '   ' },
    { message: 'x'.repeat(501) },
    { message: '<script>alert(1)</script>' },
    { message: 'Visit https://example.invalid' },
  ]

  for (const body of invalidMessages) {
    const response = await request({ path: '/api/chat/demo/messages', body })
    assert.equal(response.status, 400)
    assert.equal(response.body.success, false)
  }
  const missingIdempotencyKey = await request({
    path: '/api/chat/demo/messages',
    body: { message: 'Valid text still needs a retry key.' },
  })
  assert.equal(missingIdempotencyKey.status, 400)
  assert.match(missingIdempotencyKey.body.message, /Idempotency-Key/i)
})

test('blocks users whose account is marked chat-blocked', async (context) => {
  const blockedUser = makeUser({ chatBlocked: true })
  const { request } = await setupApi(context, [blockedUser])
  installMessageStore(context)
  const response = await request({
    path: '/api/chat/demo/messages',
    body: { message: 'Hello' },
  })
  assert.equal(response.status, 403)
  assert.match(response.body.message, /blocked from chatting/i)
})

test('enforces a five-message per-user ten-second rate limit', async (context) => {
  const { request } = await setupApi(context)
  const records = installMessageStore(context)
  const responses = []

  for (let index = 0; index < 6; index += 1) {
    responses.push(await request({
      path: '/api/chat/demo/messages',
      body: { message: `Match update ${index}` },
      headers: { 'Idempotency-Key': `rate-${index}` },
    }))
  }

  assert.deepEqual(responses.map(({ status }) => status), [201, 201, 201, 201, 201, 429])
  assert.match(responses[5].body.message, /5 messages every 10 seconds/i)
  assert.equal(records.length, 5)
})

test('rejects messages for unknown matches', async (context) => {
  const { request } = await setupApi(context)
  installMessageStore(context)
  const response = await request({
    path: '/api/chat/missing/messages',
    body: { message: 'Hello' },
    headers: { 'Idempotency-Key': 'missing-match-message' },
  })
  assert.equal(response.status, 404)
})

test('rejects abusive or repetitive content with 422 without storing or publishing it', async (context) => {
  const { request } = await setupApi(context)
  const records = installMessageStore(context)
  const response = await request({
    path: '/api/chat/demo/messages',
    body: { message: 'I will kill you' },
    headers: { 'Idempotency-Key': 'flag-threat' },
  })
  assert.equal(response.status, 422)
  assert.equal(records.length, 0)
})

test('rejects repeated spam submissions without storing a duplicate record', async (context) => {
  const { request } = await setupApi(context)
  const records = installMessageStore(context)
  await request({
    path: '/api/chat/demo/messages',
    body: { message: 'Repeated message' },
    headers: { 'Idempotency-Key': 'spam-first' },
  })
  const response = await request({
    path: '/api/chat/demo/messages',
    body: { message: 'Repeated message' },
    headers: { 'Idempotency-Key': 'spam-second' },
  })
  assert.equal(response.status, 409)
  assert.equal(records.length, 1)
})

test('paginates match history chronologically and supports before/after cursors', async () => {
  const user = makeUser()
  const records = Array.from({ length: 4 }, (_value, index) => ({
    _id: new mongoose.Types.ObjectId(),
    matchId: 'demo',
    userId: user._id,
    username: user.name,
    message: `Message ${index + 1}`,
    moderationStatus: 'approved',
    createdAt: new Date(Date.UTC(2026, 0, index + 1)),
  }))
  const originalMatchExists = Match.exists
  const originalFindOne = ChatMessage.findOne
  const originalFind = ChatMessage.find
  Match.exists = async () => ({ _id: 'demo-match' })
  ChatMessage.findOne = (filter) => query(records.find(({ _id, matchId }) => (
    String(_id) === String(filter._id) && matchId === filter.matchId
  )) || null)
  ChatMessage.find = (filter) => {
    const clauses = filter.$and
    const range = clauses.find((clause) => (
      clause.$or?.some((part) => part.createdAt)
    ))
    const cursorClause = range?.$or?.[0]
    let selected = records.filter((record) => record.matchId === 'demo')
    if (range) {
      const cursorDate = cursorClause.createdAt.$gt || cursorClause.createdAt.$lt
      const comparison = cursorClause.createdAt.$gt ? 1 : -1
      selected = selected.filter((record) => (
        comparison * (record.createdAt.getTime() - cursorDate.getTime()) > 0
      ))
    }

    return {
      sort(sort) {
        selected.sort((left, right) => (
          (left.createdAt - right.createdAt) * sort.createdAt
        ))
        return this
      },
      limit(limit) {
        this.pageLimit = limit
        return this
      },
      async lean() {
        return selected.slice(0, this.pageLimit)
      },
    }
  }

  try {
    const latest = await chatService.listMessages({ matchId: 'demo', user, limit: 2 })
    const older = await chatService.listMessages({
      matchId: 'demo',
      user,
      limit: 2,
      before: latest.nextCursor,
    })
    const newer = await chatService.listMessages({
      matchId: 'demo',
      user,
      limit: 2,
      after: String(records[1]._id),
    })

    assert.deepEqual(latest.messages.map(({ message }) => message), ['Message 3', 'Message 4'])
    assert.equal(latest.hasMore, true)
    assert.deepEqual(older.messages.map(({ message }) => message), ['Message 1', 'Message 2'])
    assert.deepEqual(newer.messages.map(({ message }) => message), ['Message 3', 'Message 4'])
  } finally {
    Match.exists = originalMatchExists
    ChatMessage.findOne = originalFindOne
    ChatMessage.find = originalFind
  }
})

test('denies unauthorized deletion and allows admin soft deletion', async (context) => {
  const owner = makeUser()
  const otherUser = makeUser()
  const admin = makeUser({ role: 'admin' })
  const { request } = await setupApi(context, [otherUser, admin])
  const message = {
    _id: new mongoose.Types.ObjectId(),
    matchId: 'demo',
    userId: owner._id,
    username: owner.name,
    message: 'Keep this conversation respectful.',
    moderationStatus: 'approved',
    createdAt: new Date(),
    deletedAt: null,
    moderatedBy: null,
  }
  const ownMessage = {
    ...message,
    _id: new mongoose.Types.ObjectId(),
    userId: otherUser._id,
    message: 'My message',
  }
  const originalFindById = ChatMessage.findById
  const originalFindByIdAndUpdate = ChatMessage.findByIdAndUpdate
  let updateCount = 0
  ChatMessage.findById = async (id) => (
    String(id) === String(ownMessage._id) ? ownMessage : message
  )
  ChatMessage.findByIdAndUpdate = async (id, update) => {
    updateCount += 1
    const target = String(id) === String(ownMessage._id) ? ownMessage : message
    Object.assign(target, update.$set)
    return target
  }
  context.after(() => {
    ChatMessage.findById = originalFindById
    ChatMessage.findByIdAndUpdate = originalFindByIdAndUpdate
  })

  const unauthorized = await request({
    method: 'DELETE',
    path: `/api/chat/messages/${message._id}`,
  })
  const removed = await request({
    user: admin,
    method: 'DELETE',
    path: `/api/chat/messages/${message._id}`,
  })
  const ownerRemoved = await request({
    user: otherUser,
    method: 'DELETE',
    path: `/api/chat/messages/${ownMessage._id}`,
  })

  assert.equal(unauthorized.status, 403)
  assert.equal(updateCount, 2)
  assert.equal(removed.status, 200)
  assert.equal(removed.body.message.moderationStatus, 'removed')
  assert.equal(removed.body.message.moderatedBy, String(admin._id))
  assert.equal(ownerRemoved.status, 200)
  assert.equal(ownerRemoved.body.message.moderatedBy, null)
})

test('two authenticated users exchange persisted messages through the match WebSocket room', async (context) => {
  const firstUser = makeUser()
  const secondUser = makeUser()
  const { request, server } = await setupApi(
    context,
    [firstUser, secondUser],
    { withWebSocket: true }
  )
  const records = installMessageStore(context)
  const clients = []

  async function connect(user) {
    const socket = new WebSocket(
      `ws://127.0.0.1:${server.address().port}/ws?matchId=demo&channels=chat`,
      {
        headers: {
          Authorization: `Bearer ${jwt.sign(
            { sub: String(user._id) },
            process.env.JWT_SECRET
          )}`,
        },
      }
    )
    const events = []
    socket.on('message', (message) => events.push(JSON.parse(message.toString())))
    clients.push(socket)
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    return { socket, events }
  }

  try {
    const first = await connect(firstUser)
    const second = await connect(secondUser)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const firstResponse = await request({
      user: firstUser,
      path: '/api/chat/demo/messages',
      body: { message: 'First fan here' },
      headers: { 'Idempotency-Key': 'first-fan-message' },
    })
    const secondResponse = await request({
      user: secondUser,
      path: '/api/chat/demo/messages',
      body: { message: 'Welcome to the match' },
      headers: { 'Idempotency-Key': 'second-fan-message' },
    })
    const deadline = Date.now() + 1000
    while (
      (first.events.length < 2 || second.events.length < 2) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }

    assert.equal(firstResponse.status, 201)
    assert.equal(secondResponse.status, 201)
    assert.equal(records.length, 2)
    assert.equal(first.events.length, 2)
    assert.equal(second.events.length, 2)
    assert.deepEqual(first.events.map(({ message }) => message.username), [
      firstUser.name,
      secondUser.name,
    ])
    assert.deepEqual(second.events.map(({ message }) => message.message), [
      'First fan here',
      'Welcome to the match',
    ])
  } finally {
    clients.forEach((client) => client.terminate())
  }
})

test('WebSocket chat broadcasts only to the subscribed match and deduplicates messages', async (context) => {
  const originalMatchExists = Match.exists
  const originalUserFindById = User.findById
  const server = http.createServer()
  configureWebSocketServer(server)
  const clients = []
  const user = makeUser()
  Match.exists = async ({ matchId }) => (
    ['demo', 'other'].includes(matchId) ? { _id: matchId } : null
  )
  User.findById = (id) => userQuery(String(id) === String(user._id) ? user : null)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  async function connect(matchId, authenticated = true) {
    const token = authenticated
      ? jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)
      : null
    const socket = new WebSocket(
      `ws://127.0.0.1:${address.port}/ws?matchId=${matchId}&channels=chat`,
      token ? {
        headers: {
          Cookie: `${COOKIE_NAME}=${encodeURIComponent(
            `s:${cookieSignature.sign(token, process.env.COOKIE_SECRET)}`
          )}`,
        },
      } : undefined
    )
    const events = []
    socket.on('message', (message) => events.push(JSON.parse(message.toString())))
    clients.push(socket)
    await new Promise((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    return { socket, events }
  }

  context.after(async () => {
    clients.forEach((client) => client.terminate())
    if (server.listening) await new Promise((resolve) => server.close(resolve))
    Match.exists = originalMatchExists
    User.findById = originalUserFindById
  })

  const demo = await connect('demo')
  const other = await connect('other')
  const anonymous = await connect('demo', false)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const message = {
    _id: new mongoose.Types.ObjectId(),
    matchId: 'demo',
    userId: new mongoose.Types.ObjectId(),
    username: 'Cricket Fan',
    message: 'Great over!',
    moderationStatus: 'approved',
    createdAt: new Date(),
  }

  assert.equal(matchSocket.publishChatMessage(message), 1)
  assert.equal(matchSocket.publishChatMessage(message), 0)
  const deadline = Date.now() + 1000
  while (demo.events.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  assert.equal(demo.events.length, 1)
  assert.equal(demo.events[0].type, 'chat.message')
  assert.equal(demo.events[0].message.matchId, 'demo')
  assert.equal(other.events.length, 0)
  assert.equal(anonymous.events.length, 0)
})
