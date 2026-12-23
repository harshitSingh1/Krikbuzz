// Run against your own deployment. No accounts or chat messages are created.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:3100').origin;
async function request(path, body, status = 200) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(10000),
    ...(body && { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(body) })
  });
  assert.equal(response.status, status, path + ' HTTP ' + response.status);
  return response;
}
const json = async (path, body) => (await request('/api/' + path, body)).json();
const demo = (path, body) => json('matches/demo/' + path, body);
assert.deepEqual(await json('health'), {status:'ok'});
assert.equal((await json('ready')).status, 'ready');
assert.match(await (await request('/')).text(), /Krikbuzz Live/);
assert.match((await request('/sw.js')).headers.get('content-type') ?? '', /javascript/);
await (await request('/manifest.webmanifest')).json();
await request('/api/matches/demo/simulate', {}, 401);
assert(Array.isArray((await demo('leaderboard')).leaderboard));
assert(Array.isArray((await demo('chat')).messages));
console.log('Shell, readiness, service worker, admin boundary and public lists passed.');

// Compare the answer against exactly the prefix that was visible to the API.
const result = await demo('ask', {question:'Who is the top scorer?'});
assert(Number.isSafeInteger(result.asOfSeq) && result.asOfSeq > 0, 'Wait for the first delivery');
const {balls} = await demo('snapshot');
const prefix = balls.filter(b => b.seq <= result.asOfSeq && b.cycle === result.cycle);
assert.equal(prefix.at(-1)?.seq, result.asOfSeq, 'Cycle changed during check. Retry.');
const totals = new Map();
for (const b of prefix) totals.set(b.batter, (totals.get(b.batter) ?? 0) + b.batRuns);
const best = Math.max(...totals.values());
if (best === 0) assert.match(result.answer, /no batter has scored/);
else {
  for (const [name, runs] of totals) if (runs === best) assert(result.answer.includes(name));
  assert(result.answer.includes(' ' + best + ' run'));
}
const refused = await demo('ask', {question:'Who will win tomorrow?'});
assert.match(refused.answer, /can.t determine/i);
console.log('Top scorer and refusal passed at sequence', result.asOfSeq);

// Allow asynchronous commentary to catch up. Require three consecutive new lines.
const deadline = Date.now() + 60000;
let after = result.asOfSeq;
while (true) {
  const {enabled, lines} = await demo('commentary');
  assert(enabled, 'Set ENABLE_AI_COMMENTARY=true');
  const ids = new Set(lines.filter(l => l.line.trim()).map(l => l.ballSeq));
  if ([1,2,3].every(n => ids.has(after+n))) break;
  if (Date.now() >= deadline) throw Error('Missing commentary after seq ' + after);
  const snapshot = await demo('snapshot');
  if (snapshot.balls[0]?.seq > after + 1) after = snapshot.balls[0].seq - 1;
  await sleep(2000);
}
console.log('Three consecutive commentary lines passed after', after);
const {summaries} = await demo('summaries');
assert(summaries.length, 'No recap yet. Retry after an innings finishes.');
for (const recap of summaries) assert.equal(recap.highlights.length, 3);
console.log('Recap shape passed. Relay mode:', (await json('realtime')).mode);
