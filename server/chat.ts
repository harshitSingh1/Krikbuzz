import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { currentUser } from './auth.js';
import { clearAbuse, type Moderator } from './moderation.js';

const input = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(280)
    .refine((t) => !t.includes('\u0000')),
});
type Route = { Params: { id: string } };
export type ChatMessage = {
  id: string;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
};

// Serialize only the rate check for this user. Never hold a database connection during inference.
async function reserve(pool: Pool, user: string) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    await c.query(
      "DELETE FROM rate_attempts WHERE user_id=$1 AND at<=clock_timestamp()-interval '10 seconds'",
      [user],
    );
    const {
      rows: [row],
    } = await c.query(
      `SELECT count(*)::int AS used,
      greatest(1,ceil(extract(epoch from min(at)+interval '10 seconds'-clock_timestamp())))::int AS wait
      FROM rate_attempts WHERE user_id=$1`,
      [user],
    );
    if (row.used < 5)
      await c.query('INSERT INTO rate_attempts(user_id) VALUES ($1)', [user]);
    await c.query('COMMIT');
    return row.used < 5 ? 0 : row.wait;
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }
}
export function chatRoutes(
  app: FastifyInstance,
  pool: Pool,
  review: Moderator,
) {
  const exists = async (id: string) =>
    (await pool.query('SELECT 1 FROM matches WHERE id=$1', [id])).rowCount;
  app.get<Route>('/api/matches/:id/chat', async (req, reply) => {
    if (!(await exists(req.params.id)))
      return reply.code(404).send({ error: 'MATCH_NOT_FOUND' });
    const { rows } = await pool.query(
      `SELECT c.id::text AS id,c.match_id AS "matchId",c.user_id AS "userId",u.name,c.text,c.created_at AS "createdAt"
      FROM chat c JOIN users u ON u.id=c.user_id WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`,
      [req.params.id],
    );
    return { messages: rows.reverse() };
  });
  app.post<Route>('/api/matches/:id/chat', async (req, reply) => {
    const actor = await currentUser(pool, req);
    if (!actor) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TEXT' });
    const id = req.params.id;
    if (!(await exists(id)))
      return reply.code(404).send({ error: 'MATCH_NOT_FOUND' });
    const wait = await reserve(pool, actor.id);
    if (wait)
      return reply
        .header('Retry-After', String(wait))
        .code(429)
        .send({ error: 'RATE_LIMITED', retryAfter: wait });
    const { text } = parsed.data;
    try {
      if (clearAbuse(text) || (await review(text)) !== 'allow')
        return reply.code(422).send({ error: 'MESSAGE_BLOCKED' });
    } catch {
      return reply.code(503).send({ error: 'MODERATION_UNAVAILABLE' });
    }
    const {
      rows: [saved],
    } = await pool.query(
      `INSERT INTO chat(match_id,user_id,text) VALUES ($1,$2,$3)
      RETURNING id::text AS id,created_at AS "createdAt"`,
      [id, actor.id, text],
    );
    const message = {
      ...saved,
      matchId: id,
      userId: actor.id,
      name: actor.name,
      text,
    };
    app.server.emit('krik:chat', message);
    return reply.code(201).send({ message });
  });
}
