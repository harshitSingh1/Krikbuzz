import { expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { database } from '../server/database.js';
import { createApp } from '../server/app.js';
import { attachHub } from '../server/hub.js';
import { tick } from '../server/tick.js';
import {
  settle,
  nextPrediction,
  bucketIndex,
  buckets,
} from '../server/picks.js';
import { opening } from '../server/cricket.js';

it('maps exact bucket edges', () => {
  expect([0, 5, 6, 10, 11, 36].map(bucketIndex)).toEqual([0, 0, 1, 1, 2, 2]);
});
it('offers the opener across innings and cycles', () => {
  for (const innings of [1, 2]) {
    const t = nextPrediction({
      cycle: 4,
      innings,
      score: { ...opening(), legalBalls: 24, deliveryInOver: 1 },
    });
    expect(t).toEqual({
      cycle: innings === 1 ? 4 : 5,
      innings: innings === 1 ? 2 : 1,
      over: 1,
    });
  }
});
it('serializes duplicate picks, locks illegal openers and scores exactly once over all nine cases', async () => {
  const pool = database(),
    app = createApp(pool);
  attachHub(app, pool);
  const id = crypto.randomUUID(),
    base = '/api/matches/' + id;
  const tokens: string[] = [],
    users: string[] = [];
  let socket: WebSocket | undefined;
  const pick = (
    who: number,
    over: number,
    bucket: string,
    cycle?: number,
    innings = 1,
  ) =>
    app.inject({
      method: 'POST',
      url: base + '/predictions',
      headers: who < 0 ? {} : { authorization: 'Bearer ' + tokens[who] },
      payload: { innings, over, bucket, cycle },
    });
  try {
    await pool.query('INSERT INTO matches(id) VALUES ($1)', [id]);
    for (let i = 0; i < 3; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          name: 'Player ' + i,
          email: id + i + '@example.com',
          password: crypto.randomUUID(),
        },
      });
      const { token, user } = res.json();
      tokens.push(token);
      users.push(user.id);
    }
    const host = await app.listen({ host: '127.0.0.1', port: 0 });
    const ws = (socket = new WebSocket(
      host.replace('http:', 'ws:') + '/ws?matchId=' + id + '&since=0',
    ));
    const boards: number[] = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'leaderboard') boards.push(m.through);
    });
    await once(ws, 'open');
    expect((await pick(-1, 1, '0-5')).statusCode).toBe(401);
    expect((await pick(0, 1, '7')).statusCode).toBe(400);
    expect((await pick(0, 1, '0-5', 2)).statusCode).toBe(409);
    const race = await Promise.all(
      Array.from({ length: 20 }, () => pick(0, 1, '0-5')),
    );
    expect(race.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(race.filter((r) => r.statusCode === 409)).toHaveLength(19);
    for (let over = 1; over <= 3; over++) {
      for (let i = over === 1 ? 1 : 0; i < 3; i++)
        expect((await pick(i, over, buckets[i])).statusCode).toBe(201);
      await tick(pool, id, over === 2 ? 'Nb' : 'Wd', true);
      expect((await pick(0, over, '0-5')).json().error).toBe('OVER_LOCKED');
      for (let j = 0; j < 6; j++)
        await tick(pool, id, j < over - 1 ? 6 : 0, true);
      const c = await pool.connect();
      try {
        expect(await settle(c, id, 1, 1, over, 99)).toBe(0);
      } finally {
        c.release();
      }
    }
    const { rows } = await pool.query(
      'SELECT points FROM predictions WHERE match_id=$1 ORDER BY over_no,array_position($2::uuid[],user_id)',
      [id, users],
    );
    expect(rows.map((r) => r.points)).toEqual([10, 3, 0, 3, 10, 3, 0, 3, 10]);
    const board = (await app.inject(base + '/leaderboard')).json().leaderboard;
    expect(board.map((r: { points: number }) => r.points)).toEqual([
      16, 13, 13,
    ]);
    expect(JSON.stringify(board)).not.toContain('@example.com');
    await expect.poll(() => boards.includes(21), { timeout: 4000 }).toBe(true);
    // Short chase. The wide wins, while the next unstarted over is void.
    await pool.query('UPDATE matches SET score=$2,innings=2 WHERE id=$1', [
      id,
      opening(2),
    ]);
    expect((await pick(0, 1, '0-5', 1, 2)).statusCode).toBe(201);
    await tick(pool, id, 1, true);
    expect((await pick(0, 2, '11+', 1, 2)).statusCode).toBe(201);
    await tick(pool, id, 'Wd', true);
    const mine = (
      await app.inject({
        url: base + '/predictions/me',
        headers: { authorization: 'Bearer ' + tokens[0] },
      })
    ).json().predictions;
    expect(mine[0]).toMatchObject({ status: 'cancelled', points: null });
    expect(mine[1]).toMatchObject({ status: 'closed', points: 10, total: 2 });
    expect((await pick(0, 1, '0-5', 2)).statusCode).toBe(201);
  } finally {
    socket?.terminate();
    await app.close();
    try {
      for (const table of ['predictions', 'balls', 'overs'])
        await pool.query('DELETE FROM ' + table + ' WHERE match_id=$1', [id]);
      await pool.query('DELETE FROM matches WHERE id=$1', [id]);
      await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [
        users,
      ]);
      await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
    } finally {
      await pool.end();
    }
  }
}, 20000);
