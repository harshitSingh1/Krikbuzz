import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { page } from './history.js';
import { teams } from './cricket.js';

// The single head read fixes the match cycle and inclusive upper bound.
// Deliveries are append-only. Newer deliveries come from the socket.
export function snapshotRoute(app: FastifyInstance, pool: Pool) {
  app.get('/api/matches/demo/snapshot', async (_, reply) => {
    const {
      rows: [m],
    } = await pool.query(`SELECT cycle,last_seq FROM matches WHERE id='demo'`);
    if (!m) return reply.code(404).send({ error: 'MATCH_NOT_FOUND' });
    const lastSeq = Number(m.last_seq);
    const {
      rows: [first],
    } = await pool.query(
      'SELECT seq FROM balls WHERE match_id=$1 AND cycle=$2 AND seq<=$3 ORDER BY innings,over_no,delivery_in_over LIMIT 1',
      ['demo', m.cycle, lastSeq],
    );
    const balls: Awaited<ReturnType<typeof page>> = [];
    let cursor = first ? Number(first.seq) - 1 : 0;
    while (cursor < lastSeq) {
      const batch = await page(pool, 'demo', cursor, lastSeq);
      if (!batch.length) throw Error('Incomplete snapshot');
      for (const b of batch) {
        if (b.seq !== cursor + 1 || b.cycle !== m.cycle)
          throw Error('Snapshot gap');
        balls.push(b);
        cursor = b.seq;
      }
    }
    return { teams, balls, lastSeq };
  });
}
