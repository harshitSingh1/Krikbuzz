# Krikbuzz Live

**[Open the live match](https://krikbuzz-live-ybu7.onrender.com)** · [Verification results](docs/verification.md) · [20-minute walkthrough](docs/walkthrough.md)

Delhi Comets and Mumbai Tides play an endless series of five-over matches. Open the match centre and watch without an account. Sign up to predict an over, post in chat or subscribe to wickets.

## Run with Node 24

Use a dedicated development PostgreSQL database. Tests create data. Never point them at the public demo. Redis is optional for a single process.

```sh
npm ci
npm --prefix web ci
cp .env.example .env
```

Skip the copy if you have an existing .env. Set DATABASE_URL, REDIS_URL if available, and a working GEMINI_API_KEY and AI_MODEL. Run these commands in the repository root.

```sh
node scripts/setup-push.mjs
npm run build
npm run migrate
npm test
npm start
```

Visit http://127.0.0.1:3100. Fastify serves the Vite build and upgrades /ws on the same port. The React entry is web/src/match/main.tsx. The sample web/src/App.tsx is unused.

## Deploy a single public service

1. Use a free Render workspace with available Free Postgres and Free Key Value slots. Choose New Blueprint, select this repo and branch **round2/deploy-verification**, and use render.yaml. Check that all three plans show Free and no paid usage is enabled. Keep the branch available while the deployment tracks it. Update the blueprint branch when switching to main.
2. In the secret prompts, enter the Gemini key and model from a free-tier project, the two VAPID values from your ignored .env and a VAPID_SUBJECT such as the repository HTTPS URL. Keep the key pair stable across deployments. Never put secrets in Git, Vite variables or screenshots. Leave APP_ORIGIN unset for same-origin hosting.
3. The Docker image runs checksum-checked migrations before starting. With WEB_CONCURRENCY=2 and REDIS_URL set, server/serve.ts launches two Fastify processes on one Linux host. Each has its own WebSocket peers and pool. They share the port through Node cluster and exchange notifications through Redis. Wait for /api/ready, then check /api/realtime and run scripts/hubs-check.mjs with the origin. Two processes on one host demonstrate cross-process delivery but share one failure domain.
4. Free web instances sleep after 15 idle minutes and have cold starts. Open the app before a scheduled walkthrough and verify a new ball arrives. Unattended 24/7 operation is not guaranteed. Free Postgres expires after 30 days and holds 1 GB. Monitor storage, compute hours, build minutes and transfer. Export before expiry if keeping data. See [Render limits](https://render.com/docs/free).
5. Keep ENABLE_AI_COMMENTARY=true. With AI_FRESH_PER_BALL=false, identical events reuse validated AI templates with the current players inserted. A fresh model call for every delivery can exhaust free quota. Check [Gemini usage](https://aistudio.google.com/rate-limit). Without the key, commentary and recaps pause and ordinary chat fails closed.

## Collect submission evidence

After one completed innings, substitute your origin below. Run the latency check from a clock-synchronised machine close to the intended audience.

```sh
node scripts/release-check.mjs https://YOUR-HOST
node scripts/live-check.mjs https://YOUR-HOST 20
```

The first check compares the top scorer against the same sequence in the snapshot, tests a refusal, samples three new commentary lines and checks recap length. The second compares 1,000 receipts across 50 sockets with HTTP history and reconnects an extra fan. Record maximum latency, p99, maximum delivery gap and replay count. A pass requires every measured delay below 1,000 ms and gaps at most 3,000 ms. Retain the output with the commit SHA and time.

For the two-process test stop local servers, export REDIS_URL in the shell and run `node scripts/cluster-check.mjs` with the development .env. It splits fans between two ports and reconnects on the other instance.

On the public link, use two browser sessions. Check signup, login, fan denial on simulate, concurrent duplicate predictions, a locked over, live standings, approved chat, HTTP 422 for abuse and HTTP 429 on the sixth attempt inside ten seconds. Verify keyboard navigation and mobile layout. After the service worker takes control, reload offline and confirm a saved score appears. Reconnect and compare the sequence. Try voice on a supporting browser and verify actual notification receipt with the tab hidden. Provider acceptance alone does not prove delivery. See [voice and alerts](docs/K15.md).

## Twenty-minute walkthrough

| Time | Show | Explain |
| --- | --- | --- |
| 0–3 min | Match and server/auth.ts | Signup assigns fan on the server. Argon2id protects passwords. Sessions store a token digest and expire after 24 hours. Simulate reloads the user role. |
| 3–6 min | server/cricket.ts and server/tick.ts | The due match row is locked. A wide advances seq but leaves legalBalls unchanged. The score, delivery, settlement and jobs commit together. A new cycle retains the global sequence. |
| 6–10 min | Disconnect a fan, then reopen the network panel | web/src/match/live.ts sends the last applied sequence. server/hub.ts groups equal cursors and reads ordered pages of 256 from server/history.ts. Only one pump sends ball frames. A new commit schedules another pass, so it cannot jump ahead of replay. A 200 ms repair interval recovers missed notices. A gap triggers reconnection. |
| 10–13 min | server/predictions.ts and server/picks.ts | The first delivery locks the over even on a wide. A unique pick and conflict handling prevent duplicate scoring. Bucket distance gives 10, 3 or 0. Settlement only touches unscored rows. |
| 13–17 min | server/ask.ts, commentary.ts and chat.ts | Ask reads one consistent cycle. Exact questions use deterministic routing. For other supported wording the model classifies intent. Code calculates numbers from rows and excludes extras from batter totals. Unsupported questions get a refusal. Commentary runs after commit. Chat reserves a rate slot before moderation and only broadcasts saved messages. |
| 17–20 min | Show test results and discuss failure modes | Redis delivers notifications. PostgreSQL holds replayable history. When Redis fails, polling repairs balls, but cross-instance chat and commentary can lag until refresh. |

### What breaks at 100,000 fans?

Measure socket memory, outbound traffic, event-loop delay, buffered bytes and database pool wait. At 1 KB per ball and 100,000 fans, a single delivery sends about 100 MB before protocol overhead. Even with a shared query, each socket still needs a write. A reconnect storm with many distinct cursors can saturate the eight-connection pool and delay live groups. Partition hubs, reserve capacity for current fans, cache recent ordered frames and bound concurrent historical reads. Keep slow-client disconnects and cursor-based recovery. Test this separately before claiming capacity.
