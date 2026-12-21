import { it, expect } from 'vitest';
import { database } from '../server/database.js';
import { createApp } from '../server/app.js';

it('returns a consistent demo cycle ready for exclusive WebSocket replay', async () => {
  const pool = database();
  const app = createApp(pool);
  try {
    const result = await app.inject('/api/matches/demo/snapshot');
    expect(result.statusCode).toBe(200);
    const { teams, balls, lastSeq } = result.json();
    expect(teams).toHaveLength(2);
    expect(balls.at(-1)?.seq ?? 0).toBe(lastSeq);
    for (const [i, ball] of balls.entries()) {
      expect(ball.cycle).toBe(balls[0].cycle);
      expect(ball.seq).toBe(lastSeq - balls.length + i + 1);
      expect(ball.matchId).toBe('demo');
    }
  } finally {
    await app.close();
    await pool.end();
  }
});
