const jwt = require('jsonwebtoken')

const COOKIE_NAME = 'token'
const TOKEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000

function generateToken(userId) {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required to sign authentication tokens')
  }

  return jwt.sign({ sub: userId.toString() }, process.env.JWT_SECRET, {
    expiresIn: '7d'
  })
}

function getAuthCookieOptions() {
  const isProduction = process.env.NODE_ENV === 'production'

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    signed: true,
    path: '/',
    maxAge: TOKEN_LIFETIME_MS
  }
}

module.exports = { generateToken, getAuthCookieOptions, COOKIE_NAME }
