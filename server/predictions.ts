import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { currentUser } from './auth.js';
import { buckets, nextPrediction } from './picks.js';

const input = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(5),
  bucket: z.enum(buckets),
  cycle: z.number().int().positive().optional(),
});
type Route = { Params: { id: string } };

export async function leaderboard(pool: Pool, id: string) {
  const { rows } = await pool.query(
    `SELECT p.user_id AS "userId",u.name,
      sum(p.points)::int AS points,count(*)::int AS played,
      (count(*) FILTER (WHERE p.points=10))::int AS correct
      FROM predictions p JOIN users u ON u.id=p.user_id
      WHERE p.match_id=$1 AND p.points IS NOT NULL
      GROUP BY p.user_id,u.name ORDER BY points DESC,correct DESC,p.user_id`,
    [id],
  );
  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

export function predictionRoutes(app: FastifyInstance, pool: Pool) {
  app.post<Route>('/api/matches/:id/predictions', async (req, reply) => {
    const user = await currentUser(pool, req);
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    const parsed = input.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'INVALID_PREDICTION' });
    const { innings, over, bucket, cycle } = parsed.data;
    const id = req.params.id;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // The simulator takes the same lock. Always validate after acquiring it.
      const {
        rows: [match],
      } = await c.query(
        'SELECT cycle,innings,score FROM matches WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!match) {
        await c.query('ROLLBACK');
        return reply.code(404).send({ error: 'MATCH_NOT_FOUND' });
      }
      const target = nextPrediction(match);
      if (
        (cycle !== undefined && cycle !== target.cycle) ||
        innings !== target.innings ||
        over !== target.over
      ) {
        await c.query('ROLLBACK');
        return reply
          .code(409)
          .send({ error: 'OVER_LOCKED', nextPrediction: target });
      }
      const key = [id, target.cycle, innings, over];
      await c.query(
        `INSERT INTO overs(match_id,cycle,innings,over_no,status)
        VALUES ($1,$2,$3,$4,'open') ON CONFLICT DO NOTHING`,
        key,
      );
      const {
        rows: [pick],
      } = await c.query(
        `INSERT INTO predictions(match_id,cycle,innings,over_no,user_id,bucket)
        SELECT match_id,cycle,innings,over_no,$5,$6 FROM overs
        WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no=$4 AND first_seq IS NULL AND status='open'
        ON CONFLICT DO NOTHING RETURNING cycle,innings,over_no AS "over",bucket,points`,
        [...key, user.id, bucket],
      );
      await c.query('COMMIT');
      if (!pick) return reply.code(409).send({ error: 'PICK_UNAVAILABLE' });
      return reply.code(201).send({ prediction: pick });
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  });
  app.get<Route>('/api/matches/:id/leaderboard', async (req, reply) => {
    const id = req.params.id;
    if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [id])).rowCount)
      return reply.code(404).send({ error: 'MATCH_NOT_FOUND' });
    return { leaderboard: await leaderboard(pool, id) };
  });
  app.get<Route>('/api/matches/:id/predictions/me', async (req, reply) => {
    const user = await currentUser(pool, req);
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    const { rows } = await pool.query(
      `SELECT cycle,innings,over_no AS "over",bucket,points,status,
      CASE WHEN status='closed' THEN total END AS total
      FROM predictions JOIN overs USING(match_id,cycle,innings,over_no)
      WHERE user_id=$1 AND match_id=$2 ORDER BY cycle DESC,innings DESC,over_no DESC LIMIT 10`,
      [user.id, req.params.id],
    );
    return { predictions: rows };
  });
}
