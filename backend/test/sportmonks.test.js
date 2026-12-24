const assert = require('node:assert/strict')
const test = require('node:test')

test('Sportmonks fixture status and team normalization stay in demo-compatible shapes', () => {
  const {
    normalizeStatus,
    normalizeTeam,
  } = require('../src/services/sportmonksSyncService')

  assert.equal(normalizeStatus({ live: true, status: '1st Innings' }), 'live')
  assert.equal(normalizeStatus({ live: true, status: '2nd Innings' }), 'live')
  assert.equal(normalizeStatus({ live: false, status: 'Stumps' }), 'live')
  assert.equal(normalizeStatus({ live: false, status: 'Finished' }), 'completed')
  assert.equal(normalizeStatus({ live: true, status: 'Finished' }), 'completed')
  assert.equal(normalizeStatus({ live: false, status: 'Scheduled' }), 'upcoming')

  const team = normalizeTeam({
    id: 41,
    name: 'Harbour Test',
    code: 'HT',
    image_path: 'https://example.test/team.png',
  }, 41, 1)

  assert.equal(team.name, 'Harbour Test')
  assert.equal(team.shortName, 'HT')
  assert.equal(team.logo, 'https://example.test/team.png')
  assert.deepEqual(team.players, [])
})

test('Sportmonks fixture dates use starting_at and never fabricate completion dates', () => {
  const {
    parseStartingTimestamp,
    parseProviderTimestamp,
  } = require('../src/services/sportmonksSyncService')

  assert.equal(
    parseStartingTimestamp({
      starting_at: '2026-12-24T13:30:00.000000Z',
    }).toISOString(),
    '2026-12-24T13:30:00.000Z'
  )
  assert.equal(parseStartingTimestamp({ starting_at: 'not-a-date' }), null)
  assert.equal(parseStartingTimestamp({}), null)
  assert.equal(parseProviderTimestamp({ starting_at: '2026-12-24T13:30:00.000000Z' }), null)
  assert.equal(
    parseProviderTimestamp({ completed_at: '2026-12-24T18:30:00.000000Z' }).toISOString(),
    '2026-12-24T18:30:00.000Z'
  )
})

test('Sportmonks status mapping separates scheduled, live, completed and postponed fixtures', () => {
  const { normalizeStatus } = require('../src/services/sportmonksSyncService')

  assert.equal(normalizeStatus({ status: 'NS', live: true }), 'upcoming')
  assert.equal(normalizeStatus({ status: 'Scheduled', live: true }), 'upcoming')
  assert.equal(normalizeStatus({ status: '1st Innings', live: true }), 'live')
  assert.equal(normalizeStatus({ status: 'Finished', live: true }), 'completed')
  assert.equal(normalizeStatus({ status: 'Aban.', live: true }), 'completed')
  assert.equal(normalizeStatus({ status: 'Postp.', live: true }), 'postponed')
})

test('Sportmonks innings totals preserve provider scores with missing or incomplete deliveries', () => {
  const { normalizeInnings } = require('../src/services/sportmonksSyncService')

  const teams = [
    { name: 'Zimbabwe', providerTeamId: 41 },
    { name: 'South Africa', providerTeamId: 40 },
  ]
  const fixture = {
    runs: [
      { inning: 1, team_id: 41, score: 132, wickets: 7, overs: 20 },
      { inning: 2, team_id: 40, score: 135, wickets: 4, overs: '15.4' },
    ],
  }

  const missingBalls = normalizeInnings(fixture, teams, [])
  assert.deepEqual(missingBalls.map((innings) => ({
    innings: innings.innings,
    battingTeamIndex: innings.battingTeamIndex,
    runs: innings.runs,
    wickets: innings.wickets,
  })), [
    { innings: 1, battingTeamIndex: 0, runs: 132, wickets: 7 },
    { innings: 2, battingTeamIndex: 1, runs: 135, wickets: 4 },
  ])
})

test('Sportmonks provider ball normalization preserves score and delivery position', () => {
  const { normalizeBall } = require('../src/services/sportmonksSyncService')

  const ball = normalizeBall({
    id: 123,
    ball: '2.4',
    scoreboard: 'S1',
    batsman: { fullname: 'Stored Batter' },
    bowler: { fullname: 'Stored Bowler' },
    score: {
      runs: 4,
      four: true,
      is_wicket: false,
      ball: true,
      name: 'Four',
    },
  }, new Map())

  assert.equal(ball.providerDeliveryId, '123')
  assert.equal(ball.innings, 1)
  assert.equal(ball.overIndex, 2)
  assert.equal(ball.legalBallNumber, 4)
  assert.equal(ball.overNumber, 3)
  assert.equal(ball.ballNumber, 4)
  assert.equal(ball.batter, 'Stored Batter')
  assert.equal(ball.bowler, 'Stored Bowler')
  assert.equal(ball.batterRuns, 4)
  assert.equal(ball.totalRuns, 4)
  assert.equal(ball.deliveryType, 'normal')
  assert.equal(ball.wicket.isWicket, false)
  assert.equal(ball.providerInningsId, 'S1')
})

test('Sportmonks provider balls normalize wides, no-balls, wickets and innings', () => {
  const { normalizeBall } = require('../src/services/sportmonksSyncService')

  const wide = normalizeBall({
    id: 501,
    ball: '2.4',
    scoreboard: 'S1',
    score: { runs: 1, name: '1 Wide', ball: false, is_wicket: false },
  }, new Map())
  assert.equal(wide.deliveryType, 'wide')
  assert.equal(wide.batterRuns, 0)
  assert.equal(wide.extras.wides, 1)
  assert.equal(wide.totalRuns, 1)

  const noBall = normalizeBall({
    id: 502,
    ball: '18.2',
    scoreboard: 'S1',
    score: {
      runs: 2,
      name: '1 No Ball + 1 Run',
      noball: 1,
      noball_runs: 1,
      ball: true,
      is_wicket: false,
    },
  }, new Map())
  assert.equal(noBall.deliveryType, 'no-ball')
  assert.equal(noBall.batterRuns, 1)
  assert.equal(noBall.extras.noBalls, 1)
  assert.equal(noBall.totalRuns, 2)

  const wicket = normalizeBall({
    id: 503,
    ball: '1.6',
    scoreboard: 'S1',
    batsmanout_id: 77,
    batsman: { fullname: 'Out Batter' },
    bowler: { fullname: 'Test Bowler' },
    score: { runs: 0, name: 'Catch Out', is_wicket: true, out: true, ball: true },
  }, new Map())
  assert.equal(wicket.wicket.isWicket, true)
  assert.equal(wicket.wicket.kind, 'caught')
  assert.equal(wicket.wicket.playerOut, 'Out Batter')
  assert.equal(wicket.bowler, 'Test Bowler')
})

test('Sportmonks service uses a mock provider response and never exports the token', async () => {
  delete process.env.SPORTMONKS_API_TOKEN
  const sportmonks = require('../src/services/sportmonksService')

  await assert.rejects(
    () => sportmonks.getFixtures(),
    (error) => error.isSportmonksError && error.statusCode === 503
  )

  process.env.SPORTMONKS_API_TOKEN = 'test-token'
  const originalFetch = global.fetch
  global.fetch = async (url) => {
    assert.equal(url.origin, 'https://cricket.sportmonks.com')
    assert.equal(url.searchParams.get('api_token'), 'test-token')
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [] }),
    }
  }

  try {
    const response = await sportmonks.getFixtures({ limit: 5 })
    assert.deepEqual(response, { data: [] })
  } finally {
    global.fetch = originalFetch
  }

  delete process.env.SPORTMONKS_API_TOKEN
})

test('Sportmonks service maps invalid credentials to a safe provider error', async () => {
  process.env.SPORTMONKS_API_TOKEN = 'invalid-test-token'
  const sportmonks = require('../src/services/sportmonksService')
  const originalFetch = global.fetch
  global.fetch = async () => ({
    ok: false,
    status: 401,
  })

  try {
    await assert.rejects(
      () => sportmonks.getFixtures(),
      (error) => (
        error.isSportmonksError &&
        error.statusCode === 502 &&
        !error.message.includes('invalid-test-token')
      )
    )
  } finally {
    global.fetch = originalFetch
    delete process.env.SPORTMONKS_API_TOKEN
  }
})

test('EADDRINUSE startup error is clear and never suggests changing the port', () => {
  const { getServerListenErrorMessage } = require('../src/utils/serverListenError')
  const message = getServerListenErrorMessage({ code: 'EADDRINUSE' })
  assert.equal(
    message,
    'Port 5000 is already in use. Stop the existing backend process before starting another instance.'
  )
})
