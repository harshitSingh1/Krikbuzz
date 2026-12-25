# Verification record

## Private browser access · 25 December 2026

A fresh non-persistent Chromium context at 390 × 844 pixels opened the public HTTPS link without cookies or a login. The live sequence advanced from 7576 to 7578. The scorecard opened and the top-scorer query returned an answer. No page errors were recorded.

Repeat with `node scripts/guest-check.mjs https://krikbuzz-live-ybu7.onrender.com` after installing Chromium as described in the [testing guide](testing.md).

## Submission cleanup · 25 December 2026

The clean build at [fc17a9b](https://github.com/harshitSingh1/Krikbuzz/commit/fc17a9bcfd1e244434e097af63187f083e878cfa) passed all 35 tests. The isolated two-server check matched 300 of 300 frames across 50 clients, replayed three missed balls and measured an 8 ms maximum delay. The largest delivery interval was 2,427 ms. Chromium passed viewport, account, reconnect, offline scorecard and live leaderboard checks. Speech and notification APIs were simulated. These measurements were taken inside the test container.

## Public deployment · 23 December 2026

[Match centre](https://krikbuzz-live-ybu7.onrender.com) · [Health](https://krikbuzz-live-ybu7.onrender.com/api/health) · [Readiness](https://krikbuzz-live-ybu7.onrender.com/api/ready) · [Relay](https://krikbuzz-live-ybu7.onrender.com/api/realtime)

At 07:34:10 UTC, a Node 24 runner in Render's build environment finished measuring the public HTTPS and WSS origin running commit 84744ae. All 50 clients received the same 20 balls (359 through 378). The script compared every frame to the HTTP history. An extra fan disconnected, missed three deliveries, reconnected with its cursor and received replay and subsequent live traffic in order.

| Measure | Observed |
| --- | ---: |
| Expected and matched frames | 1,000 / 1,000 |
| Minimum delay | 7 ms |
| 99th percentile | 16 ms |
| Maximum delay | 18 ms |
| Maximum interval between stored deliveries | 2,495 ms |

Delay is the runner's receipt timestamp minus the database creation timestamp. This assumes synchronised clocks. The test traversed the public URL from Render infrastructure. It does not measure a phone on a cellular network, a cold start or 100,000 concurrent fans.

The release probe also checked shell assets, API readiness, unauthenticated simulation denial, leaderboard and chat list shapes, the leading batter through sequence 378, a refused forecast, commentary for 379–381 and three items per returned recap. A subsequent serial HTTP probe saw only one upstream worker because proxy connections can be reused. That check failed its two-ID assertion. The revised probe sends concurrent requests.

### Second public run

At 07:38:05 UTC a second run checked deliveries 454–473. All 1,000 frames matched, replay recovered three deliveries, minimum latency was 7 ms, p99 was 112 ms and the maximum was 114 ms. The largest delivery interval was 2,579 ms. The release checks passed again, including commentary for 474–476. The concurrent probe observed two distinct hub IDs and an incoming Redis ball count increasing from 68 to 69. Both workers run on a single free Render host.

## Isolated integration tests

The initial disposable Linux run passed 35 tests in 14 files. Two servers with different ports shared PostgreSQL and Redis. With 25 fans on each port, 300 frames matched. The maximum delay was 8 ms. The extra fan switched servers after missing three deliveries. Both subscribers observed remote ball notices. This loopback result measures a different path from the public test.

## Repeat

```sh
node scripts/live-check.mjs https://krikbuzz-live-ybu7.onrender.com 20
node scripts/release-check.mjs https://krikbuzz-live-ybu7.onrender.com
node scripts/hubs-check.mjs https://krikbuzz-live-ybu7.onrender.com
```

Run the release check after a completed innings. The browser checks use disposable accounts and must run only against an isolated test database. Use `docker build --no-cache --build-arg VERIFY_BUILD=1 -t krikbuzz:verified .` for the full Linux test stage. Set VERIFY_ORIGIN separately only to probe an already live deployment you own. Build cache hits are not new measurements.

## Browser checks

The disposable two-worker build passed the following Chromium checks on 23 December 2026.

| Script | Evidence |
| --- | --- |
| ui-check.mjs | No horizontal overflow at 320, 360, 390, 768 and 1280 CSS pixels. Account creation, logout, login, tabs and a reconnect from 9 to 11 passed. |
| offline-check.mjs | Saved scorecard reopened offline at sequence 11. The new socket resumed from 11 and advanced to 15. |
| pick-check.mjs | A new fan selected 6–10 for over 4, then saw rank 1 and 10 points after settlement. |
| voice-check.mjs | Simulated recognition populated an editable transcript. The real local Ask route returned an answer and the speech stub received the same text. |
| alerts-check.mjs | Simulated permissions, subscription, unsubscribe, service-worker notification and click handling passed. |

The simulated device APIs test application logic. They do not prove microphone permission, audio output or delivery through a physical device's push provider. Chat integration tests use a controlled moderation adapter. Check live provider availability separately.
