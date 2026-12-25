# Testing Krikbuzz Live

Start with the [setup instructions](../README.md#local-setup). Use a dedicated development database for tests that write data. The public probes below do not create accounts, predictions or chat messages.

## Automated checks

| Command | What it checks |
| --- | --- |
| `npm test` | Schema, auth, cricket rules, replay, predictions, moderation, AI validation, push queues and Redis when configured |
| `node --env-file=.env scripts/cluster-check.mjs` | Starts servers on 3100 and 3101, splits 50 clients across them and reconnects a fan on the other port. Stop the local app first and set REDIS_URL. |
| `docker build --no-cache --build-arg VERIFY_BUILD=1 -t krikbuzz:verified .` | Installs disposable PostgreSQL, Redis and Chromium in the build stage. Runs the integration and browser suites without production credentials. |

For individual browser checks, run the production build locally with `npm start`, then use a second terminal. Install the test browser once with `npx playwright install chromium` or set CHROME_PATH to an existing Chromium executable.

```sh
node scripts/ui-check.mjs
node scripts/pick-check.mjs
node scripts/offline-check.mjs
node scripts/voice-check.mjs
node scripts/alerts-check.mjs
```

The UI and prediction checks create local accounts. The voice and alert checks simulate hardware APIs. A successful provider response alone cannot confirm that a device displayed a notification.

## Public probes

Run these against your own deployment after it has completed an innings. Substitute the origin if you deploy a fork.

```sh
node scripts/live-check.mjs https://krikbuzz-live-ybu7.onrender.com 20
node scripts/release-check.mjs https://krikbuzz-live-ybu7.onrender.com
node scripts/hubs-check.mjs https://krikbuzz-live-ybu7.onrender.com
node scripts/ask-check.mjs https://krikbuzz-live-ybu7.onrender.com
```

The latency test compares 1,000 WebSocket receipts with HTTP history and requires every delay below one second, gaps no longer than three seconds and ordered replay. Synchronise the runner clock first. The two-worker check samples concurrent HTTP connections because a proxy can reuse one upstream connection for serial requests. See [measured results](verification.md).

## Manual checks

- **Roles.** Create a development account. A signed-out simulation request should return 401 and a fan should receive 403. On the development database only, run `node --env-file=.env dist/role.js USER_UUID admin`. Log in again because the role change revokes sessions. Verify a successful simulation, then repeat with `fan` to restore the account.
- **Predictions.** Submit the same pick twice. Expect one 201 and one 409. After the first delivery, even a wide, the over is locked. Watch the leaderboard after settlement. A chase ending early cancels picks for unstarted overs.
- **Chat.** Use two local sessions. Verify an approved message arrives in both, abuse returns 422 and a sixth attempt in ten seconds returns 429 with Retry-After. A moderation outage returns 503. Blocked messages must stay out of history.
- **Offline.** Wait for a live score and service worker activation. Disconnect, reopen the scorecard, then restore connectivity. Check that the first new socket uses the last applied sequence.
- **Speech and notifications.** Use HTTPS or loopback. Edit a spoken question before submission, then try readback. Sign in, enable wicket alerts and select Send test alert. Confirm the browser reports receipt. Keep the browser running in the background and check that a real wicket opens the match when tapped. Stop alerts on that device or allow the ten-minute opt-in to expire.

## Gemini diagnostics

After building, these commands send sample requests to the configured model and consume provider quota. The moderation probe does not post to fan chat.

```sh
node --env-file=.env scripts/check-moderation.mjs
node --env-file=.env scripts/check-commentary.mjs
node --env-file=.env scripts/check-ask.mjs
node --env-file=.env scripts/check-summary.mjs
```

Use `node --env-file=.env scripts/commentary-status.mjs` to inspect stored job counts without calling Gemini. Append a sequence number to inspect a specific delivery. If lines are missing, check the feature flag, provider quota and worker logs before changing the simulator.
