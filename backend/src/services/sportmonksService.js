const DEFAULT_TIMEOUT_MS = 15000

function createProviderError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.isSportmonksError = true
  return error
}

function getApiToken() {
  const token = process.env.SPORTMONKS_API_TOKEN
  if (!token) {
    throw createProviderError(503, 'Sportmonks integration is not configured.')
  }
  return token
}

async function request(path, { params = {}, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const token = getApiToken()
  const url = new URL(`https://cricket.sportmonks.com/api/v2.0${path}`)
  url.searchParams.set('api_token', token)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value))
    }
  }

  const maxAttempts = 2
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })

      if (!response.ok) {
        const providerStatusCode = response.status
        if (providerStatusCode === 429) {
          if (attempt + 1 < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)))
            continue
          }
          const error = createProviderError(503, 'Sportmonks rate limit reached. Please retry later.')
          error.providerStatusCode = providerStatusCode
          throw error
        }
        if ([500, 502, 503, 504].includes(providerStatusCode) && attempt + 1 < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
          continue
        }
        if (providerStatusCode === 401 || providerStatusCode === 403) {
          const error = createProviderError(502, 'Sportmonks authentication failed.')
          error.providerStatusCode = providerStatusCode
          throw error
        }
        if (providerStatusCode === 422) {
          const error = createProviderError(502, 'Sportmonks rejected the requested data fields.')
          error.providerStatusCode = providerStatusCode
          throw error
        }
        const error = createProviderError(502, 'Sportmonks is unavailable.')
        error.providerStatusCode = providerStatusCode
        throw error
      }

      return await response.json()
    } catch (error) {
      if (error.isSportmonksError) throw error
      if (error.name === 'AbortError') {
        if (attempt + 1 < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
          continue
        }
        throw createProviderError(504, 'Sportmonks request timed out.')
      }
      if (attempt + 1 < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
        continue
      }
      throw createProviderError(502, 'Unable to connect to Sportmonks.')
    } finally {
      clearTimeout(timer)
    }
  }
}

async function getFixtures({ page = 1, limit = 50, include = true } = {}) {
  const params = {
    page,
    per_page: Math.min(100, Math.max(1, Number(limit) || 50)),
  }
  if (include) {
    params.include = 'localteam,visitorteam,venue,league,season,stage,scoreboards,runs,balls,lineup'
  }
  return request('/fixtures', { params })
}

async function getFixture(fixtureId, { include = true } = {}) {
  const params = {}
  if (include) {
    params.include = 'localteam,visitorteam,venue,league,season,stage,scoreboards,runs,balls,lineup'
  }
  return request(`/fixtures/${encodeURIComponent(fixtureId)}`, { params })
}

async function getLivescores({ include = true } = {}) {
  const params = {}
  if (include) {
    params.include = 'localteam,visitorteam,venue,league,season,stage,scoreboards,runs,balls,lineup'
  }
  return request('/livescores', { params })
}

module.exports = {
  getApiToken,
  getFixture,
  getFixtures,
  getLivescores,
  request,
}
