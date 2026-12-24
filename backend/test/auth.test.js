const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const emailService = require('../src/services/emailService')

const originalJwtSecret = process.env.JWT_SECRET
const testJwtSecret = 'auth-test-secret-that-is-at-least-thirty-two-characters'
process.env.JWT_SECRET = testJwtSecret

let deliveredOtp = null
emailService.sendSignupOtpEmail = async ({ otp }) => {
  deliveredOtp = otp
}

const simulator = require('../src/services/demoSimulator')
simulator.runDemoDelivery = async () => true
const app = require('../src/app')
const PendingSignup = require('../src/models/PendingSignup')
const User = require('../src/models/User')
const authController = require('../src/controllers/authController')

test.after(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET
  else process.env.JWT_SECRET = originalJwtSecret
})

function stub(context, target, key, implementation) {
  const original = target[key]
  target[key] = implementation
  context.after(() => {
    target[key] = original
  })
}

function createResponse() {
  return {
    statusCode: null,
    body: null,
    cookieValue: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    cookie(name, value, options) {
      this.cookieValue = { name, value, options }
      return this
    },
  }
}

test('signup hashes passwords, sends a verification code, and creates a fan session after verification', async (context) => {
  let pendingSignup
  let createdUserData
  const userId = new mongoose.Types.ObjectId()
  const user = {
    _id: userId,
    name: 'Cricket Fan',
    email: 'fan@example.test',
    role: 'fan',
    isEmailVerified: true,
    createdAt: new Date(),
  }

  stub(context, User, 'exists', async () => false)
  stub(context, PendingSignup, 'findOne', () => ({
    select: async () => null,
  }))
  stub(context, PendingSignup, 'create', async (data) => {
    pendingSignup = { ...data, _id: new mongoose.Types.ObjectId() }
    return pendingSignup
  })
  stub(context, PendingSignup, 'findOneAndUpdate', () => ({
    select: async () => ({ ...pendingSignup, attemptCount: 1 }),
  }))
  stub(context, PendingSignup, 'deleteOne', async () => ({ deletedCount: 1 }))
  stub(context, User, 'createVerified', async (data) => {
    createdUserData = data
    return user
  })

  const signupResponse = createResponse()
  await authController.sendSignupOtp({
    body: {
      name: 'Cricket Fan',
      email: ' FAN@example.test ',
      password: 'ValidPass1!',
    },
  }, signupResponse)

  assert.equal(signupResponse.statusCode, 202)
  assert.equal(signupResponse.body.email, 'fan@example.test')
  assert.equal(signupResponse.body.token, null)
  assert.equal(signupResponse.body.user, null)
  assert.equal(signupResponse.body.verificationRequired, true)
  assert.match(deliveredOtp, /^\d{6}$/)
  assert.equal(signupResponse.body.otp, undefined)
  assert.notEqual(pendingSignup.passwordHash, 'ValidPass1!')
  assert.equal(await bcrypt.compare('ValidPass1!', pendingSignup.passwordHash), true)
  assert.equal(await bcrypt.compare(deliveredOtp, pendingSignup.otpHash), true)

  PendingSignup.findOne = () => ({
    select: async () => pendingSignup,
  })
  const verificationResponse = createResponse()
  await authController.verifySignupOtp({
    body: { email: 'fan@example.test', otp: deliveredOtp },
  }, verificationResponse)

  assert.equal(verificationResponse.statusCode, 201)
  assert.equal(verificationResponse.body.user.role, 'fan')
  assert.equal(String(verificationResponse.body.user.id), String(userId))
  assert.equal(createdUserData.passwordHash, pendingSignup.passwordHash)
  assert.equal(
    jwt.verify(verificationResponse.body.token, testJwtSecret).sub,
    String(userId)
  )
  assert.equal(verificationResponse.cookieValue.name, 'token')
  assert.equal(verificationResponse.cookieValue.options.httpOnly, true)
})

test('direct signup compatibility creates only fan accounts and returns a JWT', async (context) => {
  const originalNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'test'
  context.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  })

  const userId = new mongoose.Types.ObjectId()
  let createdData = null
  stub(context, User, 'exists', async () => false)
  stub(context, User, 'createVerified', async (data) => {
    createdData = data
    return {
      _id: userId,
      name: data.name,
      email: data.email,
      role: 'fan',
      isEmailVerified: true,
      createdAt: new Date(),
    }
  })

  const response = createResponse()
  await authController.sendSignupOtp({
    body: {
      name: 'Direct Fan',
      email: 'direct@example.test',
      password: 'ValidPass1!',
      role: 'admin',
    },
  }, response)

  assert.equal(response.statusCode, 201)
  assert.equal(response.body.user.role, 'fan')
  assert.equal(response.body.user.email, 'direct@example.test')
  assert.equal(createdData.name, 'Direct Fan')
  assert.equal(await bcrypt.compare('ValidPass1!', createdData.passwordHash), true)
  assert.equal(jwt.verify(response.body.token, testJwtSecret).sub, String(userId))
})

test('login issues a JWT cookie and admin-only match actions reject fans', async (context) => {
  const fanId = new mongoose.Types.ObjectId()
  const adminId = new mongoose.Types.ObjectId()
  const users = new Map([
    [String(fanId), {
      _id: fanId,
      name: 'Cricket Fan',
      email: 'fan@example.test',
      role: 'fan',
      isEmailVerified: true,
      comparePassword: async (password) => password === 'ValidPass1!',
    }],
    [String(adminId), {
      _id: adminId,
      name: 'Match Admin',
      email: 'admin@example.test',
      role: 'admin',
      isEmailVerified: true,
    }],
  ])
  stub(context, User, 'findOne', () => ({
    select() {
      return this
    },
    then(resolve, reject) {
      return Promise.resolve(users.get(String(fanId))).then(resolve, reject)
    },
  }))
  stub(context, User, 'findById', async (id) => users.get(String(id)) || null)

  const loginResponse = createResponse()
  await authController.loginUser({
    body: { email: ' FAN@example.test ', password: 'ValidPass1!' },
  }, loginResponse)

  assert.equal(loginResponse.statusCode, 200)
  assert.equal(loginResponse.body.user.role, 'fan')
  assert.equal(
    jwt.verify(loginResponse.body.token, testJwtSecret).sub,
    String(fanId)
  )
  assert.equal(loginResponse.cookieValue.options.httpOnly, true)

  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  async function simulate(userId) {
    const token = jwt.sign({ sub: String(userId) }, testJwtSecret)
    return new Promise((resolve, reject) => {
      const request = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/matches/demo/simulate',
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }, (response) => {
        const chunks = []
        response.on('data', (chunk) => chunks.push(chunk))
        response.on('end', () => resolve({
          status: response.statusCode,
          body: JSON.parse(Buffer.concat(chunks).toString()),
        }))
      })
      request.on('error', reject)
      request.end()
    })
  }

  const fanResponse = await simulate(fanId)
  const adminResponse = await simulate(adminId)
  assert.equal(fanResponse.status, 403)
  assert.match(fanResponse.body.message, /administrator/i)
  assert.equal(adminResponse.status, 200)
})
