const nodemailer = require('nodemailer')

let transporter

function redactSecret(text, secret) {
  if (!secret) return text

  const variants = new Set([secret, secret.replace(/\s+/g, '')])
  for (const variant of variants) {
    if (!variant) continue
    const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(escaped, 'gi'), '[redacted]')
  }
  return text
}

function sanitizeSmtpText(value) {
  let text = typeof value === 'string' ? value : ''
  text = redactSecret(text, process.env.GMAIL_APP_PASSWORD || '')
  text = redactSecret(text, process.env.GMAIL_USER || '')
  text = text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(
      /\b(password|app[\s_-]*password|credential|authorization|access[\s_-]*token|refresh[\s_-]*token)\b\s*[:=]\s*["']?[^\s,"']+/gi,
      '$1=[redacted]'
    )
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .trim()

  return text.slice(0, 240) || 'No SMTP response message provided'
}

function sanitizeSmtpIdentifier(value) {
  if (typeof value !== 'string' || !value) return 'unknown'
  return sanitizeSmtpText(value).replace(/[^A-Za-z0-9_. -]/g, '_').slice(0, 64) || 'unknown'
}

function getSmtpDiagnostics(error) {
  const response = typeof error.response === 'string' && error.response
    ? error.response
    : error.message

  return {
    code: sanitizeSmtpIdentifier(error.code),
    command: sanitizeSmtpIdentifier(error.command),
    responseCode: Number.isInteger(error.responseCode) ? error.responseCode : null,
    response: sanitizeSmtpText(response)
  }
}

function getTransporter() {
  const user = process.env.GMAIL_USER
  const appPassword = process.env.GMAIL_APP_PASSWORD

  if (!user || !appPassword) {
    const error = new Error('Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.')
    error.statusCode = 503
    throw error
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user,
        pass: appPassword.replace(/\s+/g, '')
      }
    })
  }

  return transporter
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
  try {
    await getTransporter().sendMail({
      from: `"Krikbuzz Live" <${process.env.GMAIL_USER}>`,
      to: email,
      subject: 'Your Krikbuzz Live verification code',
      text: `Hello ${name},\n\nYour Krikbuzz Live verification code is ${otp}. It expires in ${expiryMinutes} minutes. Do not share this code with anyone.\n\nIf you did not request this code, you can ignore this email.`,
      html: `<p>Hello ${escapeHtml(name)},</p><p>Your Krikbuzz Live verification code is <strong>${otp}</strong>.</p><p>This code expires in ${expiryMinutes} minutes. Do not share it with anyone.</p><p>If you did not request this code, you can ignore this email.</p>`
    })
  } catch (_error) {
    console.error(`[SMTP] OTP email delivery failed: ${JSON.stringify(getSmtpDiagnostics(_error))}`)
    const error = new Error('Unable to deliver the verification email. Please try again later.')
    error.statusCode = 503
    throw error
  }
}

async function verifyEmailConfiguration() {
  try {
    await getTransporter().verify()
  } catch (originalError) {
    const error = new Error(
      'Gmail SMTP verification failed. Check GMAIL_USER and GMAIL_APP_PASSWORD.'
    )
    error.smtpDiagnostics = getSmtpDiagnostics(originalError)
    throw error
  }
}

module.exports = { sendSignupOtpEmail, verifyEmailConfiguration }
