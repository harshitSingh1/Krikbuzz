import type { PoolClient } from 'pg';
import type { State } from './cricket.js';

export const buckets = ['0-5', '6-10', '11+'] as const;
export function bucketIndex(runs: number) {
  return runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
}

// The first delivery closes the window even when it adds no legal ball.
export function nextPrediction({ cycle, innings, score }: State) {
  const over =
    Math.floor(score.legalBalls / 6) + (score.deliveryInOver ? 2 : 1);
  if (!score.finished && over <= 5) return { cycle, innings, over };
  return innings === 1
    ? { cycle, innings: 2, over: 1 }
    : { cycle: cycle + 1, innings: 1, over: 1 };
}

export async function settle(
  c: PoolClient,
  id: string,
  cycle: number,
  innings: number,
  over: number,
  total: number,
) {
  const result = await c.query(
    `UPDATE predictions SET points=CASE
    abs(array_position(ARRAY['0-5','6-10','11+'],bucket)-$5::int)
    WHEN 0 THEN 10 WHEN 1 THEN 3 ELSE 0 END, settled_at=clock_timestamp()
    WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no=$4 AND points IS NULL`,
    [id, cycle, innings, over, bucketIndex(total) + 1],
  );
  return result.rowCount;
}
