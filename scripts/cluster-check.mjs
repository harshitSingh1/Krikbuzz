// Local smoke test. Uses the existing demo database and starts two temporary servers.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';

const ports = [3100, 3101];
const origins = ports.map((port) => 'http://127.0.0.1:' + port);
const children = [];
function stop() {
  for (const child of children)
    if (child.exitCode === null && !child.killed) child.kill();
}
process.once('exit', stop);
process.once('SIGINT', () => {
  stop();
  process.exit(130);
});
process.once('SIGTERM', () => {
  stop();
  process.exit(143);
});
try {
  assert(process.env.REDIS_URL, 'Set REDIS_URL in this terminal first');
  for (const port of ports) {
    const probe = createServer();
    probe.listen(port, '127.0.0.1');
    await once(probe, 'listening');
    probe.close();
    await once(probe, 'close');
  }
  for (const port of ports) {
    children.push(
      spawn(process.execPath, ['dist/main.js'], {
        env: { ...process.env, PORT: String(port), NODE_ENV: 'development' },
        stdio: ['ignore', 'ignore', 'inherit'],
      }),
    );
  }
  const until = Date.now() + 15000;
  while (true) {
    assert(
      children.every((c) => c.exitCode === null),
      'One server stopped during startup',
    );
    const modes = await Promise.all(
      origins.map(async (origin) => {
        try {
          return (
            await (
              await fetch(origin + '/api/realtime', {
                signal: AbortSignal.timeout(1000),
              })
            ).json()
          ).mode;
        } catch {
          return 'starting';
        }
      }),
    );
    if (modes.every((mode) => mode === 'redis')) break;
    assert(
      Date.now() < until,
      'Both Redis connections must be ready. Check REDIS_URL and Docker.',
    );
    await sleep(250);
  }
  console.log(
    'Two servers connected to Redis. Checking ordered delivery and replay…',
  );
  const check = spawn(
    process.execPath,
    ['scripts/live-check.mjs', origins[0], process.argv[2] ?? '6', origins[1]],
    { stdio: 'inherit' },
  );
  children.push(check);
  const [code] = await once(check, 'exit');
  assert.equal(code, 0, 'Cluster verification failed');
} finally {
  stop();
}
