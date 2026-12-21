// Read-only. No provider calls. Optional argument is the delivery sequence to inspect.
import { database } from '../dist/database.js';
const pool = database();
try {
  const seq = process.argv[2];
  if (seq && (!/^\d+$/.test(seq) || !Number.isSafeInteger(Number(seq))))
    throw Error('invalid sequence');
  const summary = await pool.query(`SELECT j.status,count(*)::int AS jobs,
    count(c.seq)::int AS stored,
    count(*) FILTER(WHERE c.seq IS NULL AND b.created_at<now()-interval '60 seconds')::int AS missing_after_60s,
    min(j.seq) FILTER(WHERE c.seq IS NULL) AS oldest_missing_seq
    FROM jobs j JOIN balls b USING(match_id,seq) LEFT JOIN commentary c USING(match_id,seq)
    WHERE j.kind='commentary' AND j.match_id='demo' GROUP BY j.status ORDER BY j.status`);
  console.table(summary.rows);
  console.table(
    (
      await pool.query(
        `SELECT model,cache_hit,count(*) AS recent_lines FROM (SELECT model,cache_hit FROM commentary WHERE match_id='demo' ORDER BY seq DESC LIMIT 100) recent GROUP BY model,cache_hit`,
      )
    ).rows,
  );
  console.table(
    (
      await pool.query(
        `SELECT cycle,innings,model,cache_hit,highlights FROM summaries WHERE match_id='demo' ORDER BY cycle DESC,innings DESC LIMIT 2`,
      )
    ).rows,
  );
  if (seq) {
    const detail = await pool.query(
      `SELECT b.seq,j.status,j.attempts, c.seq IS NOT NULL AS stored,
    CASE WHEN j.status='pending' THEN j.available_at END AS next_retry
    FROM balls b LEFT JOIN jobs j ON b.match_id=j.match_id AND b.seq=j.seq AND j.kind='commentary'
    LEFT JOIN commentary c ON b.match_id=c.match_id AND b.seq=c.seq
    WHERE b.match_id='demo' AND b.seq=$1`,
      [seq],
    );
    console.table(detail.rows);
  }
} catch {
  console.error(
    'Check local PostgreSQL, DATABASE_URL and the optional numeric sequence.',
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
