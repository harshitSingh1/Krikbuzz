# Krikbuzz Live

**[Watch the live match](https://krikbuzz-live-ybu7.onrender.com)** · [Architecture](ARCHITECTURE.md) · [Test results](docs/verification.md) · [Code walkthrough](docs/walkthrough.md) · [Testing guide](docs/testing.md)

Delhi Comets and Mumbai Tides play a looping five-over match. Follow every delivery, predict the next over, compare your rank with other fans and ask questions about the play so far.

The public demo uses match ID `demo`. Render's free service can sleep after 15 minutes without inbound traffic. Allow about a minute for a cold start. The simulator runs while the service is awake.

In two [public tests on 23 December](docs/verification.md), 50 clients received all 2,000 expected frames across both runs. The slowest measured delivery took 114 ms from Render infrastructure.

## Try it in two minutes

1. **Watch without signing in.** Switch between Ball by ball, Scorecard and Overs. A wide adds a run and advances the delivery sequence while the legal ball count stays unchanged.
2. **Ask the match.** Try “Who is the top scorer?” and check the delivery number attached to the answer. Ask “Who will win tomorrow?” to see the refusal. Voice input and readback depend on browser support.
3. **Make a prediction.** Create a fan account, choose a bucket before the next over starts and open the leaderboard. An exact pick earns 10 points, an adjacent bucket earns 3, and the other bucket earns 0.
4. **Check recovery.** After the first score loads, go offline for a few deliveries. Reopen the scorecard, then reconnect. The client requests every ball after its saved sequence.
5. **Try fan chat and wicket alerts.** Signed-in fans can post moderated messages and opt into ten minutes of device notifications. Each completed innings also has a three-highlight recap once processing finishes.

## Test logins

**Guest** — Open the [live match](https://krikbuzz-live-ybu7.onrender.com) in a private window. Scores, commentary, standings and Ask work without a login.

**Fan** — Choose **Sign in → New here? Create account**. Use a unique email, a name and a new password of at least eight characters. Signup signs you in immediately. To test login, sign out and use the same email and password. No email verification is needed.

For a ready-to-use test login, run this from the repository root with Node 24. It creates a fresh fan, verifies sign-in and prints the credentials only in your terminal. Do not share the output.

```sh
node scripts/create-test-fan.mjs https://krikbuzz-live-ybu7.onrender.com
```

**Admin (local only)** — Start the local app, run `node scripts/create-test-fan.mjs` without an origin, then run `node --env-file=.env dist/role.js USER_UUID admin` using the printed local ID. Sign in again after the role change. Public signup always creates fans. The live admin endpoint returns 401 without a session and 403 for fans. No privileged password is published.

## Feature status

| Requirement | Status and evidence |
| --- | --- |
| M1 Auth and roles | Signup, login, expiry, revocation and admin checks passed integration tests. |
| M2 Live scoring | Legal-ball arithmetic, extra runs, innings transitions and sequenced history tested. |
| M3 Realtime | Two public 50-client runs passed with ordered replay. [Measurements](docs/verification.md) |
| M4 Predictions | Over locking, duplicate submissions, scoring and live rank updates passed. |
| M5 Fan chat | Realtime delivery, rolling limits and rejection tested with a controlled moderation adapter. Live moderation requires Gemini quota. |
| M6 AI | Public scorer, refusal, commentary and recap checks passed. [AI usage log](#ai-usage-log) |
| M7 Product quality | Five viewport widths, account flow, reconnect and a fresh mobile guest session tested. Keyboard and screen-reader controls are implemented. |
| G1 Redis | Two live WebSocket processes verified on one host. |
| G2 Recaps | Three highlights per completed innings verified. |
| Bonus | Offline reopen and catch-up passed. Voice and push flows passed simulated browser checks. Physical microphone and notification delivery remain device-dependent. |

## How a ball reaches the browser

```mermaid
flowchart TD
  A[Simulator] --> B[(PostgreSQL)]
  B --> C[Committed delivery]
  C --> D[Local WebSocket hub]
  C --> E[Redis Pub/Sub]
  E --> F[Second WebSocket hub]
  B --> G[Commentary and recap workers]
  D --> H[React clients]
  F --> H
  G --> B
```

| Concern | Implementation |
| --- | --- |
| Scoring | [Cricket rules](server/cricket.ts) handle legal balls, strike, free hits, wickets and chases. The [simulator](server/tick.ts) locks the due match and commits the score, ball, prediction settlement and jobs together. |
| Replay | [History](server/history.ts) returns ordered pages. The [hub](server/hub.ts) uses one sender for replay and live balls. [Redis](server/relay.ts) wakes other workers and a 200 ms repair loop covers missed notices. The [client](web/src/match/live.ts) rejects gaps and ignores duplicates. |
| Accounts and predictions | [Authentication](server/auth.ts) uses Argon2id and expiring bearer sessions. [Predictions](server/predictions.ts) share the simulator's match lock. A unique constraint prevents duplicate picks. The first delivery locks an over even if it is a wide. |
| Chat | [Chat](server/chat.ts) reserves up to five attempts per fan in a rolling ten-second window across workers. [Moderation](server/moderation.ts) blocks clear abuse locally and reviews other text with Gemini before publication. |
| AI | [Commentary](server/commentary.ts) runs asynchronously and reuses validated wording for equivalent deliveries. [Ask](server/ask.ts) maps a question to a supported intent and calculates statistics from stored deliveries. [Recaps](server/summary.ts) use recorded innings facts. |
| Offline and push | The [service worker](web/sw.js) caches the app shell and handles notifications. The client saves the latest score locally. [Push delivery](server/push.ts) runs outside the scoring transaction. |

## Local setup

Use Node.js 24, npm and a dedicated PostgreSQL database. Redis is required for the two-worker setup. Run commands from the repository root.

```sh
npm ci
npm --prefix web ci
```

If you need local databases, start them with Docker. These example credentials are for loopback development only.

```sh
docker run -d --name krik-db -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=replace_me -e POSTGRES_DB=krik postgres:16
docker run -d --name krik-redis -p 127.0.0.1:6379:6379 redis:7
```

Copy [`.env.example`](.env.example) to `.env` if you do not already have one. The example database URL matches the container above.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Migrations create the schema and seed the demo. |
| `REDIS_URL`, `WEB_CONCURRENCY` | Set to `redis://127.0.0.1:6379` and `2` for two processes. Leave both unset for one local process. |
| `GEMINI_API_KEY`, `AI_MODEL` | Server-side key and a model available to your project. Without a key, deterministic questions still work, ordinary chat review is unavailable and AI workers pause. |
| `ENABLE_AI_COMMENTARY`, `AI_FRESH_PER_BALL` | Set the first to `true` for commentary and recaps. Keep the second `false` to reuse validated AI templates. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Generate a stable pair with the setup script below. Use a contact URL or mailto URI as the subject. |

```sh
node scripts/setup-push.mjs
npm run build
npm run migrate
npm start
```

Open [localhost:3100](http://127.0.0.1:3100). Fastify serves the React build, HTTP API and WebSocket upgrade on one port. The frontend starts in [web/src/match/main.tsx](web/src/match/main.tsx).

## API reference

Replace `:id` with `demo`. Authenticated requests use `Authorization: Bearer <token>`.

| Method and path | Access | Request or result |
| --- | --- | --- |
| `GET /api/health` | Public | `{"status":"ok"}` |
| `GET /api/ready` | Public | Checks the database schema and demo match |
| `POST /api/auth/signup` | Public | `{email,password,name}` → `{token,user}` |
| `POST /api/auth/login` | Public | `{email,password}` → `{token,user}` |
| `GET /api/matches` | Public | Current score, last sequence and next prediction window |
| `GET /api/matches/:id/balls?since=120` | Public | Every stored delivery after 120, in order |
| `POST /api/matches/:id/predictions` | Signed in | `{innings,over,bucket}` with `0-5`, `6-10` or `11+` |
| `GET /api/matches/:id/leaderboard` | Public | Ranked totals |
| `GET /api/matches/:id/chat` / `POST /api/matches/:id/chat` | Public read, signed-in write | Latest 50 messages or submit `{text}` |
| `POST /api/matches/:id/ask` | Public | `{question}` → `{answer,asOfSeq,cycle}` |
| `POST /api/matches/:id/simulate` | Admin | Advance the match by one delivery |

Connect to `/ws?matchId=demo&since=120` using WSS on the public host. Only a `ball` frame advances the cursor. Chat, commentary and leaderboard updates travel separately on the same connection.

## AI usage log

### Development

| Date (IST) | Tool | Work and verification |
| --- | --- | --- |
| 21 Dec 2026 | ChatGPT | Project planning and implementation guidance for scoring, replay, AI features and browser functionality. The repository includes tests for these paths. |
| 23 Dec 2026 | ChatGPT / Codex | Deployment configuration, two-worker operation, release checks and walkthrough preparation. Verified with isolated integration tests and two public WebSocket runs. |
| 25 Dec 2026 | ChatGPT / Codex | Removed starter files and unused dependencies, consolidated documentation and added private-browser verification. Checked the clean build, integration suite, browser flows and public guest access. |

### Runtime

Gemini is called from the server using `GEMINI_API_KEY` and `AI_MODEL`. The example model is `gemini-3.1-flash-lite`. Provider calls are separate from the WebSocket delivery path.

| Feature | Model input and responsibility | Application checks |
| --- | --- | --- |
| Commentary | `generateBatch` selects allowed wording for each delivery. | Validate phrases against the outcome, substitute stored player names and reuse equivalent templates. |
| Ask the match | `classify` maps supported free-form questions to an intent. Exact patterns bypass inference. | `resolveIntent` checks the intent. `answerFrom` computes statistics from a frozen sequence or refuses unsupported requests. |
| Fan chat | `moderate` evaluates submitted text for abuse. | Only validated approvals are published. Rejections return 422 and provider failures return 503. |
| Recaps | `selectHighlights` chooses three eligible facts from an innings profile. | Validate the choices and use stored facts for the numbers. |

See [architecture and trade-offs](ARCHITECTURE.md) and [provider diagnostics](docs/testing.md#gemini-diagnostics).

## Verification and deployment

Run `npm test` against your migrated development database. The [testing guide](docs/testing.md) covers browser tests, Gemini checks and Redis. The [verification record](docs/verification.md) includes both 50-client public runs, the measurement method and limitations.

Deploy with the [Dockerfile](Dockerfile) and [Render Blueprint](render.yaml). The live service follows `round2/deploy-verification`. Set secrets in Render and use `/api/ready` as the health check. The two Node processes share a single free host. Free PostgreSQL expires after 30 days. See [Render's free-tier limits](https://render.com/docs/free).
