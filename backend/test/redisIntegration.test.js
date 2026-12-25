const assert = require('node:assert/strict')
const test = require('node:test')
const { spawn } = require('node:child_process')
const http = require('node:http')
const WebSocket = require('ws')

async function waitForHealth(port, deadlineMs = 20000) {
  const deadline = Date.now() + deadlineMs
  while (Date.now() < deadline) {
    const healthy = await new Promise((resolve) => {
      const request = http.get(`http://127.0.0.1:${port}/api/health`, (response) => {
        response.resume()
        resolve(response.statusCode === 200)
      })
      request.on('error', () => resolve(false))
      request.setTimeout(1000, () => {
        request.destroy()
        resolve(false)
      })
    })
    if (healthy) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

test('two backend processes exchange live demo balls through Redis', { timeout: 30000 }, async (context) => {
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379'
  const ioredis = require('ioredis')
  const probe = new ioredis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 750,
    maxRetriesPerRequest: 1,
  })

  try {
    await Promise.race([
      probe.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Redis unavailable')), 1500)),
    ])
  } catch (_error) {
    await probe.disconnect()
    context.skip('Redis is not available on 127.0.0.1:6379')
    return
  }

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    MATCH_DATA_MODE: 'demo',
    REDIS_URL: redisUrl,
  }
  const first = spawn(process.execPath, ['src/server.js'], {
    cwd: require('node:path').resolve(__dirname, '..'),
    env: { ...env, PORT: '5101' },
    stdio: 'ignore',
  })
  const second = spawn(process.execPath, ['src/server.js'], {
    cwd: require('node:path').resolve(__dirname, '..'),
    env: { ...env, PORT: '5102' },
    stdio: 'ignore',
  })

  context.after(async () => {
    first.kill('SIGTERM')
    second.kill('SIGTERM')
    await probe.quit().catch(() => probe.disconnect())
  })

  assert.equal(await waitForHealth(5101), true)
  assert.equal(await waitForHealth(5102), true)

  const clients = [5101, 5102].map((port) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0&channels=match`)
    const sequences = []
    socket.on('message', (raw) => {
      const event = JSON.parse(raw.toString())
      if (event.type === 'ball' && Number.isSafeInteger(event.seq)) sequences.push(event.seq)
    })
    return { socket, sequences }
  })

  context.after(() => {
    for (const client of clients) client.socket.terminate()
  })

  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    if (
      clients[0].sequences.length >= 2 &&
      clients[1].sequences.length >= 2
    ) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  for (const client of clients) {
    assert.ok(client.sequences.length >= 2)
    assert.equal(
      new Set(client.sequences).size,
      client.sequences.length,
      'duplicate sequences must not be delivered'
    )
  }
  const sharedSequences = clients[0].sequences.filter((seq) =>
    clients[1].sequences.includes(seq)
  )
  assert.ok(sharedSequences.length >= 2)
})
