const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const User = require('../models/User')
const { COOKIE_NAME } = require('../utils/generateToken')

async function protect(req, res, next) {
  const authorization = req.get('authorization')
  const bearerToken = authorization && authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : null
  const token = (req.signedCookies && req.signedCookies[COOKIE_NAME])
    || (req.cookies && req.cookies[COOKIE_NAME])
    || bearerToken

  if (!token) {
    return res.status(401).json({ message: 'Authentication required' })
  }

  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ message: 'Authentication is not configured on the server' })
  }

  let payload
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET)
  } catch (_error) {
    return res.status(401).json({ message: 'Invalid or expired authentication token' })
  }

  if (
    typeof payload !== 'object' ||
    typeof payload.sub !== 'string' ||
    !mongoose.Types.ObjectId.isValid(payload.sub)
  ) {
    return res.status(401).json({ message: 'Invalid authentication token' })
  }

  const user = await User.findById(payload.sub)
  if (!user || !user.isEmailVerified) {
    return res.status(401).json({ message: 'Authentication account no longer exists' })
  }

  req.user = user
  return next()
}

module.exports = { protect }
