const { randomInt } = require('node:crypto')

function generateOTP() {
  return randomInt(100000, 1000000).toString()
}

module.exports = generateOTP
