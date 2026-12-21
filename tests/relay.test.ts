import { it, expect } from 'vitest';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { database } from '../server/database.js';
import { attachHub } from '../server/hub.js';
import { tick } from '../server/tick.js';

it('keeps the default hub independent of Redis', async () => {
  const pool = database(),
    app = createApp(pool);
  try {
    attachHub(app, pool, { url: '', channel: 'unused' });
    expect((await app.inject('/api/realtime')).json().mode).toBe('local');
  } finally {
    await app.close();
    await pool.end();
  }
});

it.skipIf(!process.env.REDIS_URL)(
  'relays committed balls, approved chat and stored commentary once across two Redis subscribers',
  async () => {
    const pool = database(),
      id = crypto.randomUUID();
    const apps = [createApp(pool, false, async () => 'allow'), createApp(pool)];
    const options = {
      url: process.env.REDIS_URL!,
      channel: 'krikbuzz:test:' + id,
    };
    const sockets: WebSocket[] = [];
    let uid: string | undefined;
    try {
      await pool.query('INSERT INTO matches(id) VALUES($1)', [id]);
      const [notify] = apps.map((app) => attachHub(app, pool, options));
      const hosts = await Promise.all(
        apps.map((app) => app.listen({ host: '127.0.0.1', port: 0 })),
      );
      const status = async () =>
        Promise.all(
          apps.map(async (app) => (await app.inject('/api/realtime')).json()),
        );
      await expect
        .poll(async () => (await status()).map((r) => r.mode), {
          timeout: 6000,
        })
        .toEqual(['redis', 'redis']);
      const frames = hosts.map(() => [] as string[]);
      await Promise.all(
        hosts.map(async (host, i) => {
          const ws = new WebSocket(
            host.replace('http:', 'ws:') + '/ws?matchId=' + id + '&since=0',
          );
          sockets.push(ws);
          ws.on('message', (raw) => {
            const b = JSON.parse(raw.toString());
            frames[i].push(
              b.type === 'ball' ? String(b.seq) : (b.message?.text ?? b.line),
            );
          });
          await once(ws, 'open');
        }),
      );
      await tick(pool, id, 4, true);
      notify();
      await expect.poll(async () => (await status())[1].receivedBalls).toBe(1);
      await pool.query(
        "INSERT INTO commentary(match_id,seq,line,model) VALUES($1,1,'Four!','fixture')",
        [id],
      );
      apps[0].server.emit('krik:line', {
        matchId: id,
        ballSeq: 1,
        line: 'Four!',
      });
      const { user, token } = (
        await apps[0].inject({
          method: 'POST',
          url: '/api/auth/signup',
          payload: {
            name: 'Fan',
            email: id + '@example.com',
            password: crypto.randomUUID(),
          },
        })
      ).json();
      uid = user.id;
      const response = await apps[0].inject({
        method: 'POST',
        url: '/api/matches/' + id + '/chat',
        headers: { authorization: 'Bearer ' + token },
        payload: { text: 'Nice shot' },
      });
      expect(response.statusCode).toBe(201);
      // A commit without any notification must arrive through the periodic repair read.
      await tick(pool, id, 1, true);
      await expect
        .poll(() => frames.map((f) => [...f].sort()), { timeout: 3000 })
        .toEqual(Array(2).fill(['1', '2', 'Four!', 'Nice shot']));
      const [a, b] = await status();
      expect(a.receivedBalls).toBe(0);
      expect(b).toMatchObject({
        receivedChat: 1,
        receivedLines: 1,
        receivedBalls: 1,
      });
    } finally {
      for (const socket of sockets) socket.terminate();
      await Promise.all(apps.map((app) => app.close()));
      try {
        for (const t of ['chat', 'sessions', 'rate_attempts'])
          await pool.query('DELETE FROM ' + t + ' WHERE user_id=$1', [uid]);
        await pool.query('DELETE FROM users WHERE id=$1', [uid]);
        for (const t of ['commentary', 'balls', 'overs'])
          await pool.query('DELETE FROM ' + t + ' WHERE match_id=$1', [id]);
        await pool.query('DELETE FROM matches WHERE id=$1', [id]);
      } finally {
        await pool.end();
      }
    }
  },
  15000,
);
