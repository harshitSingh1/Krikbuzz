import { it, expect, vi } from 'vitest';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { database } from '../server/database.js';
import { createApp } from '../server/app.js';
import { attachHub } from '../server/hub.js';
import { moderate, clearAbuse } from '../server/moderation.js';

it('checks provider output and fails closed on malformed output', async () => {
  expect(clearAbuse('You are an idiot')).toBe(true);
  expect(clearAbuse('terrible over')).toBe(false);
  vi.stubEnv('GEMINI_API_KEY', 'fake-unit-test');
  const response = (text: string) =>
    Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(response('{"decision":"allow"}'))
      .mockResolvedValueOnce(response('{"decision":"block"}'))
      .mockResolvedValueOnce(response('{"decision":"maybe"}')),
  );
  try {
    expect(await moderate('Nice shot')).toBe('allow');
    expect(await moderate('abusive fixture')).toBe('block');
    await expect(moderate('unknown')).rejects.toThrow();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it('publishes approved chat only to its match and rate-limits concurrent submissions', async () => {
  const pool = database();
  const app = createApp(pool, false, async (text) => {
    if (text === 'outage') throw Error('timeout');
    return text === 'reject' ? 'block' : 'allow';
  });
  attachHub(app, pool);
  const id = crypto.randomUUID(),
    other = crypto.randomUUID();
  const url = '/api/matches/' + id + '/chat';
  const sockets: WebSocket[] = [];
  let uid: string | undefined;
  try {
    await pool.query('INSERT INTO matches(id) VALUES($1),($2)', [id, other]);
    const host = await app.listen({ host: '127.0.0.1', port: 0 });
    const { user, token } = (
      await app.inject({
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
    const post = (text: string) =>
      app.inject({
        method: 'POST',
        url,
        payload: { text },
        headers: { authorization: 'Bearer ' + token },
      });
    const messages: string[][] = [[], [], []];
    for (const room of [id, id, other]) {
      const received = messages[sockets.length];
      const ws = new WebSocket(
        host.replace('http:', 'ws:') + '/ws?matchId=' + room + '&since=0',
      );
      sockets.push(ws);
      ws.on('message', (data) => {
        const m = JSON.parse(data.toString());
        if (m.type === 'chat') received.push(m.message.text);
      });
      await once(ws, 'open');
    }
    expect(
      (await app.inject({ method: 'POST', url, payload: { text: 'hello' } }))
        .statusCode,
    ).toBe(401);
    expect((await post('   ')).statusCode).toBe(400);
    expect((await post('reject')).statusCode).toBe(422);
    expect((await post('outage')).statusCode).toBe(503);
    expect((await post('kill yourself')).statusCode).toBe(422);
    expect((await app.inject(url)).json().messages).toEqual([]);
    await pool.query(
      "UPDATE rate_attempts SET at=now()-interval '11 seconds' WHERE user_id=$1",
      [uid],
    );
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => post('Nice shot ' + i)),
    );
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(5);
    expect(
      Number(results.find((r) => r.statusCode === 429)?.headers['retry-after']),
    ).toBeGreaterThan(0);
    await expect.poll(() => messages.map((m) => m.length)).toEqual([5, 5, 0]);
    const history = (await app.inject(url)).json().messages;
    expect(history).toHaveLength(5);
    expect(JSON.stringify(history)).not.toContain('@example.com');
    expect(messages[0].sort()).toEqual(
      history.map((m: { text: string }) => m.text).sort(),
    );
    expect(messages[1].sort()).toEqual(messages[0]);
    await pool.query(
      "UPDATE rate_attempts SET at=now()-interval '11 seconds' WHERE user_id=$1",
      [uid],
    );
    expect((await post('Next over')).statusCode).toBe(201);
  } finally {
    for (const s of sockets) s.terminate();
    await app.close();
    try {
      for (const t of ['chat', 'rate_attempts', 'sessions'])
        await pool.query('DELETE FROM ' + t + ' WHERE user_id=$1', [uid]);
      await pool.query('DELETE FROM users WHERE id=$1', [uid]);
      await pool.query('DELETE FROM matches WHERE id IN ($1,$2)', [id, other]);
    } finally {
      await pool.end();
    }
  }
}, 15000);
