async function moderateMessage(message) {
  const normalized = typeof message === 'string' ? message.normalize('NFKC').trim() : ''
  const blockedPatterns = [
    /\b(?:fuck(?:ing)?|shit|bitch|asshole|bastard|idiot|moron)\b/i,
    /\b(?:i(?:'ll| will) (?:kill|hurt|stab)|kill you|hurt you)\b/i,
    /\b(?:hate|exterminate)\s+(?:you|them|[a-z]+\s+people)\b/i,
  ]
  const isBlocked = blockedPatterns.some((pattern) => pattern.test(normalized))
  if (isBlocked) {
    return {
      approved: false,
      allowed: false,
      reason: 'Abusive content detected',
    }
  }
  return {
    approved: true,
    allowed: true,
    reason: null,
  }
}

module.exports = { moderateMessage }
