# Krikbuzz Live architecture

[Live demo](https://krikbuzz-live-ybu7.onrender.com) · [Setup and API](README.md) · [Test evidence](docs/verification.md)

One Docker service runs two Node.js processes on the same Linux host. Each Fastify process owns its WebSocket connections and a PostgreSQL pool. Both serve the React build. The primary process in [serve.ts](server/serve.ts) shares the listening port and coordinates shutdown.

## Request and event flow

```mermaid
flowchart TD
  Fan[Mobile browser] -->|HTTPS and WSS| Port[Shared listening port]
  Port --> A[Fastify worker A]
  Port --> B[Fastify worker B]
  A <-->|Queries and transactions| DB[(PostgreSQL)]
  B <-->|Queries and transactions| DB
  A <-->|Event notices| R[Redis Pub/Sub]
  B <-->|Event notices| R
  DB --> Jobs[Leased background jobs]
  Jobs -->|Delivery or innings facts| AI[Gemini]
  Jobs -->|Wicket notification| Push[Web Push service]
  Jobs -->|Validated results| DB
```

The job handlers run inside the application processes. Chat moderation and optional question classification call Gemini during their own HTTP requests. Neither runs inside the simulator transaction. The browser stores the shell in Cache Storage and the last score snapshot in local storage.

## Data model

The SQL migrations define [core records](db/0001_core.sql), the [AI cache](db/0002_ai_cache.sql) and [push delivery](db/0003_wicket_alerts.sql). A cycle is one five-over-per-side game in the repeating demo. Sequence numbers continue across cycles.

| Tables | Identity and purpose |
| --- | --- |
| `users`, `sessions` | A user UUID owns expiring sessions. Normalised email is unique. Argon2id protects passwords. The session key is a digest of a random bearer token. |
| `matches` | Match ID identifies the current cycle, innings, score, last sequence and next due time. This row serialises competing writes. |
| `overs` | Match, cycle, innings and over number identify a prediction window. First and last sequence, total and status record its lifecycle. |
| `balls` | Primary key (match, sequence) supports ordered replay. A second unique key identifies the delivery within an over. Each row stores the outcome and score after the ball. |
| `predictions` | The over key plus user ID permits one pick per fan. Points remain null until settlement. The leaderboard aggregates scored picks. |
| `chat`, `rate_attempts` | Approved messages have an ID, author, match and timestamp. Per-user attempt timestamps enforce a rolling window across workers. |
| `jobs`, `commentary` | A job is identified by kind, match and delivery sequence. A commentary line belongs to one stored delivery. |
| `summaries`, `ai_cache` | One recap per match, cycle and innings. Model and input key identify reusable, validated wording or highlight choices. |
| `wicket_subscriptions`, `wicket_queue` | A unique device endpoint has an expiry. Subscriber, match and sequence identify each queued notification. |

## Three correctness guarantees

### 1. A delivery and its consequences commit together

Both workers poll for due matches. [tick.ts](server/tick.ts) claims the due row with `FOR UPDATE SKIP LOCKED`. The transaction advances the score, updates the over, stores the ball, settles due picks and queues eligible work. A rollback leaves the old cursor intact. Wides and no-balls advance the sequence without increasing legal balls. Run rate uses six times total runs divided by legal balls.

[Predictions](server/predictions.ts) lock the same match row and recheck the target before inserting. An opening wide closes the window. Bucket distance determines 10, 3 or 0 points. A chase that ends early cancels unstarted overs.

### 2. Replay stays ordered while new deliveries arrive

The [client](web/src/match/live.ts) resumes from the last sequence it applied. After 120 it requests `/ws?matchId=demo&since=120`. The [hub](server/hub.ts) groups peers by match and cursor, reads up to 256 ordered rows per group and sends only the next expected sequence. If 124 commits during replay, the same sender delivers 121 through 124 in order. A pending wake-up schedules the next read. Chat and commentary never advance this cursor.

[Redis](server/relay.ts) wakes the other hub after a commit. A 200 ms repair poll catches missed notices. [HTTP history](server/history.ts) freezes the upper sequence at request start so an active match cannot extend a response forever. Slow sockets are paused and eventually disconnected to bound buffered data.

### 3. Numbers come from stored play

[Ask](server/ask.ts) reads one consistent snapshot. Known wording maps directly to an intent. Other supported wording can use Gemini classification. The server validates the intent and calculates totals, ties and scope from stored rows. The answer includes a cycle and sequence. Unsupported requests receive a refusal.

[Commentary](server/commentary.ts) and [recaps](server/summary.ts) use leased jobs. A model chooses from permitted delivery phrases or eligible highlights. Code validates the choices and supplies names and statistics. [Chat](server/chat.ts) reserves a rate slot before inference and only persists approved text. Provider failure returns 503 instead of publishing unchecked text.

## Trade-offs and failure modes

| Decision | Benefit | Limitation and next step |
| --- | --- | --- |
| Two workers on one free host | Exercises cross-process Redis delivery with one public URL | Both share CPU and a failure domain. Use multiple hosts for independent failover. Free hosting can sleep, pausing the simulator. |
| PostgreSQL replay and repair polling | A lost Redis notice cannot permanently lose a stored ball | Distinct reconnect cursors increase database work. Bound concurrent replay reads and cache recent frames at larger scale. Chat and AI updates can lag during a Redis outage. |
| Cached AI wording | Repeated equivalent outcomes consume fewer free-tier requests | Phrasing can repeat. Quota exhaustion delays new commentary and can interrupt moderation. |
| Device-local offline score | A fan can reopen a saved scorecard without connectivity | The snapshot stays stale until reconnect. New picks and chat require a connection. Push delivery depends on browser permission and provider availability. |

At 100,000 fans, a 1 KB frame requires roughly 100 MB of outbound data per delivery. Sending that within a second requires roughly 800 Mb/s before overhead. Measure socket buffers, event-loop delay, egress and database pool wait. Split fan-out across hosts and reserve capacity for live clients during reconnect storms. The [50-client measurements](docs/verification.md) do not establish capacity at that scale.
