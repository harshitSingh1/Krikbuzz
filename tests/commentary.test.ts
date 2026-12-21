import { it, expect, vi } from 'vitest';
import { database } from '../server/database.js';
import { tick } from '../server/tick.js';
import {
  generateLine,
  generateBatch,
  processBatch,
  processOne,
  vocabulary,
  type Line,
} from '../server/commentary.js';

const ball = {
  kind: 'legal',
  bat_runs: 4,
  extras: 0,
  wicket: false,
  batter_id: 'Delhi #2',
  bowler_id: 'Mumbai #8',
};
it('only accepts event-compatible Gemini output and inserts stored names', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-only');
  const result = (action: string) =>
    Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              {
                text: JSON.stringify({
                  ball0: {
                    subject: '{batter}',
                    call: 'Four!',
                    action,
                  },
                }),
              },
            ],
          },
        },
      ],
    });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(result('finds the boundary for four.'))
      .mockResolvedValueOnce(result('makes 999 runs.')),
  );
  try {
    expect((await generateLine(ball)).line).toBe(
      'Four! Delhi #2 finds the boundary for four.',
    );
    await expect(generateLine(ball)).rejects.toThrow('Unsupported commentary');
    for (const n of [0, 1, 2, 3, 4, 6])
      expect(vocabulary({ ...ball, bat_runs: n })[2].length).toBeGreaterThan(0);
    expect(vocabulary({ ...ball, wicket: true })[1]).toEqual(['{bowler}']);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it('keeps ticking during delayed inference, fences claims and retries failed jobs', async () => {
  const pool = database(),
    id = crypto.randomUUID();
  const sent: Line[] = [];
  const notify = (line: Line) => sent.push(line);
  const generate = async () => ({ line: 'A stored line', model: 'test' });
  const enqueue = async (seq: number) =>
    pool.query(
      "INSERT INTO jobs(kind,match_id,seq) VALUES('commentary',$1,$2)",
      [id, seq],
    );
  try {
    await pool.query('INSERT INTO matches(id) VALUES($1)', [id]);
    await tick(pool, id, 4, true);
    await enqueue(1);
    const waiting = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const delayed = processOne(
      pool,
      id,
      async () => {
        entered.resolve();
        await waiting.promise;
        return generate();
      },
      notify,
    );
    await entered.promise;
    expect(await processOne(pool, id, generate, notify)).toBe(false);
    expect(await tick(pool, id, 1, true)).toBe(true);
    expect(sent).toHaveLength(0);
    await pool.query(
      "UPDATE jobs SET lease_until=now()-interval '1 second' WHERE match_id=$1",
      [id],
    );
    await processOne(pool, id, generate, notify);
    waiting.resolve();
    await delayed;
    expect(sent).toEqual([{ matchId: id, ballSeq: 1, line: 'A stored line' }]);
    await enqueue(2);
    await expect(
      processOne(
        pool,
        id,
        async () => {
          throw Error('quota');
        },
        notify,
      ),
    ).rejects.toThrow('quota');
    expect(
      (
        await pool.query(
          'SELECT status FROM jobs WHERE match_id=$1 AND seq=2',
          [id],
        )
      ).rows[0].status,
    ).toBe('pending');
    await pool.query('UPDATE jobs SET available_at=now() WHERE match_id=$1', [
      id,
    ]);
    await processOne(pool, id, generate, notify);
    expect(sent.map((m) => m.ballSeq)).toEqual([1, 2]);
    expect(
      (await pool.query('SELECT * FROM commentary WHERE match_id=$1', [id]))
        .rowCount,
    ).toBe(2);
    for (const n of [3, 4]) {
      await tick(pool, id, 1, true);
      await enqueue(n);
    }
    const batch = vi.fn(async (events: (typeof ball)[]) =>
      Promise.all(events.map(() => generate())),
    );
    await processBatch(pool, id, batch, notify);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(sent.map((m) => m.ballSeq).sort()).toEqual([1, 2, 3, 4]);
  } finally {
    try {
      for (const table of ['jobs', 'commentary', 'balls', 'overs'])
        await pool.query('DELETE FROM ' + table + ' WHERE match_id=$1', [id]);
      await pool.query('DELETE FROM matches WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  }
}, 12000);
it('uses one request for two deliveries and rejects swapped output', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-only');
  const four = {
    call: 'Four!',
    subject: '{batter}',
    action: 'finds the boundary for four.',
  };
  const wide = {
    call: 'Wide!',
    subject: '{bowler}',
    action: 'concedes a wide.',
  };
  const reply = (ball0: object, ball1: object) =>
    Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: JSON.stringify({ ball0, ball1 }) }] },
        },
      ],
    });
  const mock = vi
    .fn()
    .mockResolvedValueOnce(reply(four, wide))
    .mockResolvedValueOnce(reply(wide, four));
  vi.stubGlobal('fetch', mock);
  const input = [ball, { ...ball, kind: 'wide', bat_runs: 0, extras: 1 }];
  try {
    const result = await generateBatch(input);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(result.map((r) => r.line)).toEqual([
      'Four! Delhi #2 finds the boundary for four.',
      'Wide! Mumbai #8 concedes a wide.',
    ]);
    await expect(generateBatch(input)).rejects.toThrow(
      'Unsupported commentary',
    );
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
