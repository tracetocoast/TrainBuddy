const crypto = require('crypto')

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex')
}

function isTokenHash(value) {
  return /^[a-f0-9]{64}$/i.test(String(value || ''))
}

module.exports = { hashToken, isTokenHash }
