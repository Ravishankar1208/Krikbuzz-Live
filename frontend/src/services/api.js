import axios from 'axios'

function getApiBaseUrl() {
  const configuredUrl = import.meta.env.VITE_API_URL?.trim()
  if (!configuredUrl) return '/api'

  const normalizedUrl = configuredUrl.replace(/\/+$/, '')
  if (normalizedUrl === '/api' || normalizedUrl.endsWith('/api')) {
    return normalizedUrl
  }
  return `${normalizedUrl}/api`
}

const api = axios.create({
  baseURL: getApiBaseUrl(),
  withCredentials: true,
  timeout: 15000,
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const config = error.config || {}
    let path = 'unknown'
    if (typeof config.url === 'string') {
      try {
        path = new URL(config.url, config.baseURL).pathname
      } catch (_error) {
        path = config.url.split(/[?#]/, 1)[0].slice(0, 120)
      }
    }

    const status = error.response?.status ?? null
    const category = status === 401 || path.startsWith('/auth')
      ? 'authentication'
      : path.startsWith('/matches')
        ? 'matches'
        : 'api'
    const failureType = error.response
      ? 'http'
      : 'network-or-cors'

    console.error('[API] Request failed', {
      category,
      method: typeof config.method === 'string' ? config.method.toUpperCase() : 'UNKNOWN',
      path,
      status,
      code: typeof error.code === 'string' ? error.code : null,
      failureType,
    })

    return Promise.reject(error)
  }
)

export default api
