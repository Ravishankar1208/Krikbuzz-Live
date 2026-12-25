const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.CLIENT_URL =
  'http://localhost:5173,https://krikbuzz-live-gilt-seven.vercel.app'

const app = require('../src/app')

let server

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
})

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
})

function request(method, headers) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: '127.0.0.1',
      port: server.address().port,
      path: '/api/health',
      method,
      headers,
    }, (response) => {
      response.resume()
      response.on('end', () => resolve(response))
    })

    request.on('error', reject)
    request.end()
  })
}

test('allows the local origin with credentialed API responses', async () => {
  const response = await request('GET', {
    Origin: 'http://localhost:5173',
  })

  assert.equal(response.statusCode, 200)
  assert.equal(
    response.headers['access-control-allow-origin'],
    'http://localhost:5173'
  )
  assert.equal(response.headers['access-control-allow-credentials'], 'true')
})

test('preflights requested API methods and headers for the local origin', async () => {
  const response = await request('OPTIONS', {
    Origin: 'http://localhost:5173',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type,authorization',
  })

  const allowedMethods = response.headers['access-control-allow-methods']
    .split(',')
    .map((method) => method.trim())

  assert.equal(response.statusCode, 204)
  assert.equal(
    response.headers['access-control-allow-origin'],
    'http://localhost:5173'
  )
  assert.equal(response.headers['access-control-allow-credentials'], 'true')
  assert.ok(allowedMethods.includes('GET'))
  assert.ok(allowedMethods.includes('POST'))
  assert.equal(
    response.headers['access-control-allow-headers'],
    'content-type,authorization'
  )
})

test('continues allowing local development and does not allow unknown origins', async () => {
  const localResponse = await request('GET', { Origin: 'http://localhost:5173' })
  const unconfiguredResponse = await request('GET', { Origin: 'https://unknown.example' })

  assert.equal(
    localResponse.headers['access-control-allow-origin'],
    'http://localhost:5173'
  )
  assert.equal(unconfiguredResponse.headers['access-control-allow-origin'], undefined)
})

test('allows the exact Vercel production origin and rejects unrelated origins', async () => {
  const productionResponse = await request('GET', {
    Origin: 'https://krikbuzz-live-gilt-seven.vercel.app',
  })
  const unrelatedResponse = await request('GET', {
    Origin: 'https://krikbuzz-live-three-jade.vercel.app',
  })

  assert.equal(
    productionResponse.headers['access-control-allow-origin'],
    'https://krikbuzz-live-gilt-seven.vercel.app'
  )
  assert.equal(
    productionResponse.headers['access-control-allow-credentials'],
    'true'
  )
  assert.equal(unrelatedResponse.headers['access-control-allow-origin'], undefined)
})

