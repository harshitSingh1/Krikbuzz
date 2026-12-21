import { it, expect, vi } from 'vitest';
import { database } from '../server/database.js';
import { tick } from '../server/tick.js';
import { cachedLines } from '../server/commentary.js';
import { summarizeNext, report, validate } from '../server/summary.js';

it('rejects invalid editorial choices even in a one-wide chase', () => {
  const { profile, facts } = report(
    [
      {
        bat_runs: 0,
        extras: 1,
        over_no: 1,
        batter_id: 'A',
        score_after: {
          finished: true,
          runs: 1,
          wickets: 0,
          overs: '0.0',
          result: 'Mumbai Tides won',
        },
      },
    ],
    2,
  );
  expect(facts.batting).toContain('No runs');
  expect(facts.finish).toContain('Mumbai Tides won');
  expect(() => validate(profile, ['finish', 'over', 'over'])).toThrow();
  expect(() => validate(profile, ['finish', 'batting', '999'])).toThrow();
  expect(() => validate(profile, ['finish', 'batting', 'over'])).not.toThrow();
});
it('reuses only validated model wording, separates events and binds the correct players', async () => {
  const pool = database(),
    model = crypto.randomUUID();
  vi.stubEnv('AI_MODEL', model);
  const a = {
    kind: 'legal',
    bat_runs: 4,
    extras: 0,
    wicket: false,
    batter_id: 'A',
    bowler_id: 'B',
  };
  const b = { ...a, batter_id: 'C' };
  const generate = vi.fn(async () => [
    { model, line: 'Four! {batter} finds the boundary for four.' },
  ]);
  try {
    const first = await cachedLines(pool, [a, b], generate);
    expect(first.map((x) => x.cacheHit)).toEqual([false, true]);
    const again = await cachedLines(pool, [b], generate);
    expect(again[0].line).toBe('Four! C finds the boundary for four.');
    expect(generate).toHaveBeenCalledTimes(1);
    await expect(
      cachedLines(pool, [{ ...a, bat_runs: 0 }], generate),
    ).rejects.toThrow();
    expect(generate).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllEnvs();
    await pool.query('DELETE FROM ai_cache WHERE model=$1', [model]);
    await pool.end();
  }
});
it('retries invalid output and rebuilds numbers across cycles with identical editorial profiles', async () => {
  const pool = database(),
    id = crypto.randomUUID();
  vi.stubEnv('AI_MODEL', id);
  try {
    await pool.query('INSERT INTO matches(id) VALUES($1)', [id]);
    for (const runs of [1, 2] as const) {
      for (let i = 0; i < 30; i++) await tick(pool, id, runs, true);
      await pool.query(
        "INSERT INTO jobs(kind,match_id,seq) SELECT 'summary',id,last_seq FROM matches WHERE id=$1",
        [id],
      );
      if (runs === 1) {
        await expect(
          summarizeNext(pool, id, async () => ['finish', 'finish', 'batting']),
        ).rejects.toThrow();
        await pool.query(
          'UPDATE jobs SET available_at=now() WHERE match_id=$1',
          [id],
        );
      }
      const select = vi.fn(async () => ['finish', 'batting', 'over']);
      expect(await summarizeNext(pool, id, select)).toBe(true);
      expect(select).toHaveBeenCalledTimes(runs === 1 ? 1 : 0);
      expect(await summarizeNext(pool, id, select)).toBe(false);
      for (let i = 0; i < 10; i++) await tick(pool, id, 'W', true);
    }
    const { rows } = await pool.query(
      'SELECT highlights,cache_hit FROM summaries WHERE match_id=$1 ORDER BY cycle',
      [id],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].highlights[0]).toContain('30/0');
    expect(rows[1].highlights[0]).toContain('60/0');
    expect(rows[1].highlights[2]).toContain('12 runs');
    expect(rows[1].cache_hit).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    await pool.query('DELETE FROM ai_cache WHERE model=$1', [id]);
    for (const table of ['summaries', 'jobs', 'balls', 'overs'])
      await pool.query('DELETE FROM ' + table + ' WHERE match_id=$1', [id]);
    await pool.query('DELETE FROM matches WHERE id=$1', [id]);
    await pool.end();
  }
}, 15000);
