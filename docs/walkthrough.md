# Krikbuzz Live rehearsal

Open the live site, server/tick.ts, server/hub.ts and server/ask.ts before starting. Keep the Network panel on WS. Use a clean browser profile and use a demo password you never reuse. Explain each step in your own words.

## 0–3 minutes • From delivery to scoreboard

Watch a wide or no-ball. Compare seq, score.legalBalls, score.overs and score.runRate in two frames. A wide at 17/1 after 1.5 makes it 18/1 after 1.5. The denominator stays 11, so the rate becomes 9.82. A legal single then makes it 19/1 after 2.0, rate 9.50. Over notation is not decimal division.

Open server/cricket.ts. Point to the free-hit flag, strike rotation, target check and cycle transition. A chase can end on an extra. The final score remains visible until the next delivery. This is a five-over simulation with a limited outcome set, not a complete implementation of every dismissal.

Open server/tick.ts. Each worker checks for a due match. FOR UPDATE SKIP LOCKED lets just one transaction claim it. The transaction stores the delivery, advances the match, settles the over and schedules jobs. Rollback keeps the old sequence intact. After commit, a wake-up tells hubs to read. A crash between commit and notification doesn't erase the ball.

## 3–7 minutes • Reconnect while the game continues

Use the browser's offline mode for about eight seconds. Show the saved score, reconnect, and inspect the new WebSocket URL and frames. The cursor is the last ball applied by that browser. If it was 120, the client requests since=120. If 124 arrives during replay, the same sender delivers 121, 122, 123, 124 in order.

- web/src/match/live.ts ignores old sockets by generation, ignores duplicates and reconnects on a gap. The snapshot loads the current cycle for a fresh visit. An existing connection resumes from its own cursor.
- server/history.ts orders rows by seq. The HTTP response freezes its upper bound at request start. The socket pump keeps asking for the next page, so new commits remain reachable.
- server/hub.ts shares a page of up to 256 deliveries among sockets with the same match and cursor. One pump sends all ball frames. A concurrent wake-up sets pending. The 200 ms repair interval recovers missed notices. A send advances the server-side cursor, but only the client knows what it actually applied.
- server/relay.ts passes notifications and IDs through Redis. PostgreSQL retains the replay history. Chat and commentary use separate events and never move the ball cursor. A relay outage can delay cross-worker chat until history is refreshed.

## 7–11 minutes • Fair scoring and chat

Sign in, choose a bucket, and follow the over into the leaderboard. Explain why reading the clock in the browser is insufficient. The prediction and simulator use the same match row lock. The first delivery closes the window even when it is illegal. A database constraint and conflict handling reject simultaneous duplicates. Cycle separates repeated matches with the same innings and over. For an actual total of 11, the three buckets earn 0, 3 and 10. Only unsettled picks are updated.

Show server/auth.ts. Signup always assigns fan. Argon2id protects passwords and the database stores session digests. An admin check reads the current role. A missing token gives 401 and a signed-in fan gets 403 on simulate.

Show server/chat.ts. Locking a user row serializes rate reservations across both workers. Five attempts fit in ten seconds. A blocked attempt still consumes a slot. No database connection is held while the model evaluates text. Abuse returns 422, a sixth attempt returns 429, and provider failure returns 503. Only approved, saved messages are broadcast.

## 11–15 minutes • Defend the AI boundary

Ask “Who is the top scorer?” and “Who will win tomorrow?” Show the sequence in the first response and the refusal in the second. In server/ask.ts a single database statement snapshots the current cycle. Common questions match exact patterns. For other allowed phrasing Gemini can classify intent. A constrained schema, vocabulary and intent checks restrict the result. Code sums bat_runs, excludes extras, preserves ties and formats the answer. A surprising answer should be checked against asOfSeq, since the match may have moved on. The classifier can misunderstand a question even though it cannot supply a made-up statistic.

In server/commentary.ts point to the leased jobs, attempted claim number and allowed phrases for that delivery. A late worker cannot overwrite a newer claim. Repeated equivalent deliveries reuse validated Gemini wording. Player names are filled from the event. Model timeouts can delay a line without delaying the score. The recap worker chooses highlights from recorded facts. Show three items from a completed innings.

## 15–18 minutes • Bonus demonstration

- Wait for the service worker to control the page. Go offline and reopen the scorecard. The shell comes from Cache Storage and the last score from local storage. Offline picks cannot be submitted. Reconnect and show catch-up.
- Use the microphone if supported. Review the transcript before asking. Read the answer aloud. Speech support and permission vary by device.
- With permission on a real device, sign in and enable wicket alerts for ten minutes. Send a test to that subscription and verify receipt. A successful provider response only proves acceptance. Check a real wicket with the page in the background.

## 18–20 minutes • What breaks at 100,000?

Start with a budget. One 1 KB frame sent 100,000 times is about 100 MB per delivery. Delivering within one second takes about 800 Mb/s before overhead. Grouping readers saves database reads but each socket still needs its own write. A reconnect storm adds many distinct cursors and can saturate each worker's eight-connection pool. Monitor maximum fan-out time, event-loop lag, socket buffers, DB pool wait and job age.

Two worker processes on one free host share memory limits, CPU and a failure domain. The next step would be multiple hosts, bounded replay concurrency, a shared recent-frame buffer and separate capacity for live delivery. Redis Pub/Sub alone does not guarantee replay. Test under slow networks, worker restarts and Redis interruption before claiming scale. Render can sleep after inactivity and Gemini has a free quota. Neither is an uptime guarantee.
