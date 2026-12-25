const assert = require('node:assert/strict')
const test = require('node:test')
const nodemailer = require('nodemailer')
const { sendSignupOtpEmail } = require('../src/services/emailService')

test('OTP delivery logs sanitized SMTP diagnostics without credentials or recipient', async (context) => {
  const originalUser = process.env.GMAIL_USER
  const originalPassword = process.env.GMAIL_APP_PASSWORD
  const originalCreateTransport = nodemailer.createTransport
  const originalConsoleError = console.error
  const smtpUser = 'smtp-user@example.test'
  const smtpPassword = 'smtp-test-app-password'
  let logOutput = ''

  context.after(() => {
    if (originalUser === undefined) delete process.env.GMAIL_USER
    else process.env.GMAIL_USER = originalUser
    if (originalPassword === undefined) delete process.env.GMAIL_APP_PASSWORD
    else process.env.GMAIL_APP_PASSWORD = originalPassword
    nodemailer.createTransport = originalCreateTransport
    console.error = originalConsoleError
  })

  process.env.GMAIL_USER = smtpUser
  process.env.GMAIL_APP_PASSWORD = smtpPassword
  nodemailer.createTransport = () => ({
    sendMail: async () => {
      const error = new Error(`Authentication failed for ${smtpUser} ${smtpPassword}`)
      error.code = 'EAUTH'
      error.command = 'AUTH PLAIN'
      error.responseCode = 535
      error.response = `535 Authentication failed for ${smtpUser} ${smtpPassword}`
      throw error
    }
  })
  console.error = (...args) => {
    logOutput += args.join(' ')
  }

  await assert.rejects(
    sendSignupOtpEmail({
      email: 'recipient@example.test',
      name: 'Test User',
      otp: '123456',
      expiryMinutes: 5
    }),
    (error) => error.statusCode === 503
  )

  assert.match(logOutput, /\[SMTP\] OTP email delivery failed/)
  assert.match(logOutput, /EAUTH/)
  assert.doesNotMatch(logOutput, new RegExp(smtpUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.doesNotMatch(logOutput, new RegExp(smtpPassword))
  assert.doesNotMatch(logOutput, /recipient@example\.test/)
})
