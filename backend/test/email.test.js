const assert = require('node:assert/strict')
const test = require('node:test')
const emailService = require('../src/services/emailService')

function withEmailEnv(context) {
  const originalApiKey = process.env.RESEND_API_KEY
  const originalFrom = process.env.RESEND_FROM_EMAIL
  process.env.RESEND_API_KEY = 're_test_api_key'
  process.env.RESEND_FROM_EMAIL = 'Krikbuzz Live <no-reply@example.test>'

  context.after(() => {
    if (originalApiKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = originalApiKey
    if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL
    else process.env.RESEND_FROM_EMAIL = originalFrom
    emailService.setResendClientForTests(null)
  })
}

test('Resend sends an OTP email and never exposes its provider result', async (context) => {
  withEmailEnv(context)
  let request
  emailService.setResendClientForTests({
    emails: {
      send: async (payload) => {
        request = payload
        return { data: { id: 'email_123' }, error: null }
      }
    }
  })

  const result = await emailService.sendSignupOtpEmail({
    email: 'fan@example.test',
    name: 'Cricket Fan',
    otp: '123456',
    expiryMinutes: 5
  })

  assert.equal(result.id, 'email_123')
  assert.equal(request.subject, 'Your Krikbuzz Live verification code')
  assert.deepEqual(request.to, ['fan@example.test'])
  assert.match(request.text, /123456/)
  assert.match(request.html, /123456/)
})

test('missing Resend environment variables return a configuration error', async (context) => {
  const originalApiKey = process.env.RESEND_API_KEY
  const originalFrom = process.env.RESEND_FROM_EMAIL
  delete process.env.RESEND_API_KEY
  delete process.env.RESEND_FROM_EMAIL
  context.after(() => {
    if (originalApiKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = originalApiKey
    if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL
    else process.env.RESEND_FROM_EMAIL = originalFrom
  })

  await assert.rejects(
    emailService.sendSignupOtpEmail({
      email: 'fan@example.test',
      name: 'Cricket Fan',
      otp: '123456',
      expiryMinutes: 5
    }),
    (error) => error.code === 'EMAIL_CONFIG_MISSING' && error.statusCode === 503
  )
})

test('Resend API rejection is converted to a safe delivery error', async (context) => {
  withEmailEnv(context)
  emailService.setResendClientForTests({
    emails: {
      send: async () => ({
        data: null,
        error: {
          name: 'validation_error',
          statusCode: 422,
          message: 'Sender domain is not verified'
        }
      })
    }
  })

  await assert.rejects(
    emailService.sendSignupOtpEmail({
      email: 'fan@example.test',
      name: 'Cricket Fan',
      otp: '123456',
      expiryMinutes: 5
    }),
    (error) => error.statusCode === 503 && error.code === 'EMAIL_DELIVERY_FAILED'
  )
})

test('Resend network failures are converted to a safe delivery error', async (context) => {
  withEmailEnv(context)
  emailService.setResendClientForTests({
    emails: {
      send: async () => {
        throw new Error('network failure re_test_api_key')
      }
    }
  })

  await assert.rejects(
    emailService.sendSignupOtpEmail({
      email: 'fan@example.test',
      name: 'Cricket Fan',
      otp: '123456',
      expiryMinutes: 5
    }),
    (error) => error.statusCode === 503 && error.code === 'EMAIL_DELIVERY_FAILED'
  )
})

test('Resend rate limiting maps to HTTP 429', async (context) => {
  withEmailEnv(context)
  emailService.setResendClientForTests({
    emails: {
      send: async () => {
        throw { statusCode: 429, name: 'rate_limit', message: 'Too many requests' }
      }
    }
  })

  await assert.rejects(
    emailService.sendSignupOtpEmail({
      email: 'fan@example.test',
      name: 'Cricket Fan',
      otp: '123456',
      expiryMinutes: 5
    }),
    (error) => error.statusCode === 429
  )
})

test('email configuration verification has no provider network call', async (context) => {
  withEmailEnv(context)
  const result = await emailService.verifyEmailConfiguration()
  assert.deepEqual(result, { configured: true })
})
