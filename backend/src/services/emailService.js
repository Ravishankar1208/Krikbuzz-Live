const { Resend } = require('resend')

let resendClient

function sanitizeProviderText(value) {
  let text = typeof value === 'string' ? value : ''
  text = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/re_[A-Za-z0-9_-]+/gi, '[redacted-api-key]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(
      /\b(api[_ -]?key|authorization|bearer|password|token)\b\s*[:=]?\s*["']?[^\s,"']+/gi,
      '$1=[redacted]'
    )
    .trim()

  return text.slice(0, 240) || 'No provider response message available'
}

function getProviderDiagnostics(error) {
  const details = error && typeof error === 'object'
    ? error
    : { message: String(error || '') }

  return {
    name: sanitizeProviderText(details.name).replace(/[^A-Za-z0-9_. -]/g, '_').slice(0, 64),
    statusCode: Number.isInteger(details.statusCode)
      ? details.statusCode
      : (Number.isInteger(details.status) ? details.status : null),
    message: sanitizeProviderText(details.message)
  }
}

function getEmailConfig() {
  const apiKey = typeof process.env.RESEND_API_KEY === 'string'
    ? process.env.RESEND_API_KEY.trim()
    : ''
  const from = typeof process.env.RESEND_FROM_EMAIL === 'string'
    ? process.env.RESEND_FROM_EMAIL.trim()
    : ''

  if (!apiKey || !from) {
    const error = new Error('Resend email is not configured.')
    error.statusCode = 503
    error.code = 'EMAIL_CONFIG_MISSING'
    throw error
  }

  return { apiKey, from }
}

function getResendClient() {
  if (!resendClient) {
    const { apiKey } = getEmailConfig()
    resendClient = new Resend(apiKey)
  }
  return resendClient
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character])
}

async function sendSignupOtpEmail({ email, name, otp, expiryMinutes }) {
  const { from } = getEmailConfig()
  let result
  try {
    result = await getResendClient().emails.send({
      from,
      to: [email],
      subject: 'Your Krikbuzz Live verification code',
      text: `Hello ${name},\n\nYour Krikbuzz Live verification code is ${otp}. It expires in ${expiryMinutes} minutes. Do not share this code with anyone.\n\nIf you did not request this code, you can ignore this email.`,
      html: `<p>Hello ${escapeHtml(name)},</p><p>Your Krikbuzz Live verification code is <strong>${otp}</strong>.</p><p>This code expires in ${expiryMinutes} minutes. Do not share it with anyone.</p><p>If you did not request this code, you can ignore this email.</p>`
    })
  } catch (providerError) {
    console.error(`[Email] OTP delivery failed: ${JSON.stringify(getProviderDiagnostics(providerError))}`)
    const error = new Error('Unable to deliver the verification email. Please try again later.')
    error.statusCode = providerError?.statusCode === 429 ? 429 : 503
    error.code = 'EMAIL_DELIVERY_FAILED'
    throw error
  }

  if (result?.error) {
    console.error(`[Email] OTP delivery rejected: ${JSON.stringify(getProviderDiagnostics(result.error))}`)
    const error = new Error('Unable to deliver the verification email. Please try again later.')
    error.statusCode = result.error.statusCode === 429 ? 429 : 503
    error.code = 'EMAIL_DELIVERY_FAILED'
    throw error
  }

  return { id: result?.data?.id || null }
}

async function verifyEmailConfiguration() {
  getEmailConfig()
  return { configured: true }
}

function setResendClientForTests(client) {
  resendClient = client
}

module.exports = {
  sendSignupOtpEmail,
  verifyEmailConfiguration,
  setResendClientForTests
}
