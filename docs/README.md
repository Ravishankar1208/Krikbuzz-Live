# Krikbuzz Live project structure

This project keeps the React client and Express API separate.

## Frontend

- `frontend/src/App.jsx` is the current top-level React view.
- `frontend/src/main.jsx` mounts the React application and router.
- `frontend/src/index.css` contains the Tailwind CSS entry point.
- `frontend/src/components/` holds reusable UI components, grouped by common,
  home, match, prediction, leaderboard, chat, and AI responsibilities.
- `frontend/src/pages/` holds page-level components.
- `frontend/src/context/` is for shared React state.
- `frontend/src/hooks/` is for reusable React hooks.
- `frontend/src/services/` is for HTTP and socket clients.
- `frontend/src/routes/` is for application route declarations.

## Backend

- `backend/src/server.js` starts the HTTP listener.
- `backend/src/app.js` configures Express routes and provides `GET /api/health`.
- `backend/src/config/` is for database and socket configuration.
- `backend/src/models/` is for data models.
- `backend/src/controllers/` is for request handlers.
- `backend/src/routes/` is for API route definitions.
- `backend/src/middleware/` is for request and error middleware.
- `backend/src/services/` is for application services.
- `backend/src/sockets/` is for realtime event handlers.
- `backend/src/utils/` is for shared utilities.

## Documentation

- `docs/` contains project documentation.

## Live match module

The backend creates the `demo` match when it starts after connecting to MongoDB.
Its synthetic teams are Harbour Hawks and Metro Strikers. The demo uses two
innings of two overs each. An innings ends at ten wickets or twelve legal
deliveries; the second innings also ends as soon as the target is reached. The
simulator stops when the match is completed and does not reset or replay a
completed match automatically.

Delivery outcomes are selected from these weights: dot 30%, single 30%, double
10%, triple 1%, four 13%, six 6%, wicket 5%, wide 2%, no-ball 1%, bye 1%, and
leg-bye 1%. A wide or no-ball adds extras but not a legal delivery. The scoring
service is authoritative for totals, wickets, legal-ball counts, overs, run
rate, innings changes, and the chase target.

The simulator starts a delivery immediately and then schedules deliveries at
1000 ms intervals without overlapping a previous delivery. It saves each Ball,
updates the Match score, and only then publishes the ball event. On startup,
the simulator rebuilds the active demo score from persisted balls. A completed
demo remains completed because this module does not include a simulator reset
or control API.

The Match Centre uses `GET /api/matches` for match summaries and
`GET /api/matches/:id/balls?since=0` for ball history. The admin-authenticated
`POST /api/matches/:id/balls` endpoint validates and persists a delivery, applies
the same scoring service, updates the Match, and publishes only after both
database writes succeed. WebSocket clients connect to
`/ws?matchId=demo&since=0`; replay and live messages use
`{ "type": "ball", "seq": 1, "ball": { ... } }`.

The backend still requires `MONGO_URI`, `JWT_SECRET`, `COOKIE_SECRET`, and
`CLIENT_URL` as configured by its startup validation. The frontend optionally
uses `VITE_API_URL` for the HTTP API base URL; its default is
`http://localhost:5000/api`, and the WebSocket URL is derived from that origin.
Signup OTP delivery requires `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in the
backend environment. Configure them in local backend `.env` and in the hosting
provider (not only in a local `.env` file). `RESEND_FROM_EMAIL` must use a
verified Resend sender or domain. Check backend logs for sanitized `[Email]`
diagnostics if delivery fails. An account is created only after the
email OTP is verified, so a failed OTP delivery also prevents signup from
completing.

## Demo signup OTP bypass

Set `DEMO_AUTH_BYPASS_OTP=true` in the backend environment to create accounts
directly after password validation, without sending OTP email. Set it to `false`
to restore the existing OTP signup, verification, resend, expiry and attempt
limit flow. This flag is enforced by the backend and must not be supplied by the
frontend.

## Sportmonks real match data

Set `MATCH_DATA_MODE=real` and configure `SPORTMONKS_API_TOKEN` in
`backend/.env` to enable real fixtures. The backend reads the token only on the
server, never returns it to the frontend, and polls the verified Sportmonks
fixture and livescore endpoints. Keep `MATCH_DATA_MODE=demo` to run the existing
synthetic simulator.

In real mode, the backend uses the Sportmonks v2 fixture endpoints:

- `GET https://cricket.sportmonks.com/api/v2.0/fixtures`
- `GET https://cricket.sportmonks.com/api/v2.0/livescores`

The account used for verification returned 100 fixture records and supports the
`localteam`, `visitorteam`, `venue`, `scoreboards`, `runs`, `balls`, and
`lineup` fixture includes. It returned zero current livescores. Fixture detail
requests for sampled IDs returned HTTP 422, so real fixture discovery and sync
currently use the fixture-list endpoint rather than fixture-detail endpoints.
No real-time or ball-by-ball support should be inferred beyond data included in
the verified fixture-list responses.

Real matches are stored as `sportmonks-{fixtureId}` and are kept separate from
the `demo` match and `demo-cycle-*` archives. Admin users can trigger a manual
sync with `POST /api/matches/sync-real` only while `MATCH_DATA_MODE=real`.
Automatic polling defaults to 60 seconds and can be changed with
`SPORTMONKS_POLL_INTERVAL_MS` (bounded between 30 and 300 seconds).

## API contracts

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` → `{ "token": "...", "user": {...} }`
- `POST /api/auth/login` → `{ "token": "...", "user": {...} }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)

Protected APIs accept either the signed `token` cookie or an
`Authorization: Bearer <JWT>` header.

## Redis multi-instance setup

Set `REDIS_URL=redis://127.0.0.1:6379` to enable match-event pub/sub across
backend instances. Redis is optional; if it is unavailable, each instance
continues delivering local WebSocket events without Redis.

Start Redis locally with:

```bash
docker compose up -d redis
```

Start the frontend and backend separately:

```bash
cd backend
npm install
npm start

cd ../frontend
npm install
npm run build
npm run dev
```
