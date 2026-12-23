// Require two different hub IDs behind one public origin. Use fresh connections
// to avoid reusing a connection pinned to a single worker.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
const url = new URL('/api/realtime', process.argv[2]);
const hubs = new Map();
for (let n = 0; n < 40; n++) {
  const res = await fetch(url, { headers:{connection:'close'}, signal:AbortSignal.timeout(10000) });
  assert(res.ok);
  const hub = await res.json();
  assert.equal(hub.mode, 'redis');
  if (!hubs.has(hub.instance)) hubs.set(hub.instance, { before:hub.receivedBalls, after:hub.receivedBalls });
  hubs.get(hub.instance).after = hub.receivedBalls;
  if (hubs.size === 2 && [...hubs.values()].some(h=>h.after > h.before)) break;
  await pause(250);
}
console.log('Observed hubs and incoming Redis ball counters', Object.fromEntries(hubs));
assert.equal(hubs.size, 2);
assert([...hubs.values()].some(h=>h.after > h.before));
console.log('PASS: two live Redis hubs exchanged a new ball');
