import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { sendNotification, type PushSubscription } from 'web-push';
import { z } from 'zod';
import { currentUser } from './auth.js';

const providers = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);
export function permittedEndpoint(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      u.pathname.length > 1 &&
      u.href === value &&
      (providers.has(u.hostname) ||
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname))
    );
  } catch {
    return false;
  }
}
const subscription = z.object({
  endpoint: z.string().max(2048).refine(permittedEndpoint),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z
      .string()
      .regex(/^[\w-]{87}$/)
      .refine((k) => Buffer.from(k, 'base64url')[0] === 4),
  }),
});
const configured = () =>
  !!(process.env.VAPID_PRIVATE_KEY && process.env.VAPID_PUBLIC_KEY);
export function pushRoutes(app: FastifyInstance, pool: Pool) {
  app.get('/api/push/key', async () => ({
    publicKey: configured() ? process.env.VAPID_PUBLIC_KEY : null,
  }));
  const limited = { config: { rateLimit: { max: 20, timeWindow: 60000 } } };
  app.post('/api/push/subscribe', limited, async (req, reply) => {
    const user = await currentUser(pool, req);
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    if (!configured()) return reply.code(503).send({ error: 'PUSH_DISABLED' });
    const parsed = subscription.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'INVALID_SUBSCRIPTION' });
    const { endpoint, keys } = parsed.data;
    const {
      rows: [row],
    } = await pool.query(
      `INSERT INTO wicket_subscriptions(user_id,endpoint,keys) VALUES($1,$2,$3)
 ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,expires_at=excluded.expires_at
 WHERE wicket_subscriptions.keys=excluded.keys RETURNING expires_at AS "expiresAt"`,
      [user.id, endpoint, keys],
    );
    if (!row) return reply.code(409).send({ error: 'SUBSCRIPTION_CONFLICT' });
    return row;
  });
  // Possession of the browser subscription is required even for this read.
  app.post('/api/push/status', limited, async (req, reply) => {
    const parsed = subscription.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'INVALID_SUBSCRIPTION' });
    const {
      rows: [row],
    } = await pool.query(
      'SELECT expires_at AS "expiresAt" FROM wicket_subscriptions WHERE endpoint=$1 AND keys=$2 AND expires_at>now()',
      [parsed.data.endpoint, parsed.data.keys],
    );
    return { expiresAt: row?.expiresAt ?? null };
  });
  // Fixed payload, explicitly requested by the device holding this active subscription.
  app.post(
    '/api/push/test',
    { config: { rateLimit: { max: 4, timeWindow: 60000 } } },
    async (req, reply) => {
      if (!configured())
        return reply.code(503).send({ error: 'PUSH_DISABLED' });
      const parsed = subscription
        .extend({ testId: z.string().uuid(), background: z.boolean().optional() })
        .safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_SUBSCRIPTION' });
      const { endpoint, keys, testId, background } = parsed.data;
      // Schedule on the server, independent of browser visibility or timer throttling.
      // Check membership after the delay so expiry and unsubscribe are respected.
      if (background) await new Promise<void>(resolve => setTimeout(resolve, 6000));
      const {
        rows: [device],
      } = await pool.query(
        'SELECT id FROM wicket_subscriptions WHERE endpoint=$1 AND keys=$2 AND expires_at>now()',
        [endpoint, keys],
      );
      if (!device) return reply.code(410).send({ error: 'EXPIRED' });
      try {
        const result = await send(
          { endpoint, keys },
          JSON.stringify({
            testId,
            title: 'Krikbuzz • Test alert',
            body: 'Wicket notifications are enabled on this device.',
          }),
        );
        return { accepted: true, providerStatus: result.statusCode };
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        req.log.warn({ providerStatus: status }, 'Test notification failed');
        if (status === 410 || status === 404) {
          await pool.query('DELETE FROM wicket_subscriptions WHERE id=$1', [
            device.id,
          ]);
          return reply.code(410).send({ error: 'EXPIRED' });
        }
        return reply
          .code(502)
          .send({ error: 'PUSH_FAILED', providerStatus: status ?? null });
      }
    },
  );
  // The device can revoke its own subscription even after the fan signs out.
  app.post('/api/push/unsubscribe', limited, async (req, reply) => {
    const parsed = subscription.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ error: 'INVALID_SUBSCRIPTION' });
    await pool.query(
      'DELETE FROM wicket_subscriptions WHERE endpoint=$1 AND keys=$2',
      [parsed.data.endpoint, parsed.data.keys],
    );
    return reply.code(204).send();
  });
}
type Sender = (sub: PushSubscription, payload: string) => Promise<unknown>;
const send = (sub: PushSubscription, payload: string) =>
  sendNotification(sub, payload, {
    TTL: 30,
    timeout: 5000,
    urgency: 'high',
    vapidDetails: {
      subject:
        process.env.VAPID_SUBJECT ||
        'https://github.com/harshitSingh1/Krikbuzz',
      publicKey: process.env.VAPID_PUBLIC_KEY!,
      privateKey: process.env.VAPID_PRIVATE_KEY!,
    },
  });
export async function deliverWickets(
  pool: Pool,
  sender: Sender = send,
  matchId = 'demo',
  log?: FastifyInstance['log'],
) {
  const { rows } = await pool.query(
    `WITH due AS (
 SELECT subscriber,match_id,seq FROM wicket_queue WHERE match_id=$1 AND due<=now() ORDER BY due LIMIT 10 FOR UPDATE SKIP LOCKED)
 UPDATE wicket_queue q SET attempts=q.attempts+1,due=now()+interval '10 seconds'
 FROM due d,wicket_subscriptions s,balls b
 WHERE (q.subscriber,q.match_id,q.seq)=(d.subscriber,d.match_id,d.seq)
 AND s.id=q.subscriber AND b.match_id=q.match_id AND b.seq=q.seq
 RETURNING q.*,s.endpoint,s.keys,b.batter_id,b.score_after,b.cycle,
 s.expires_at>now() AND b.wicket AND b.created_at>now()-interval '30 seconds' AS fresh`,
    [matchId],
  );
  await Promise.all(
    rows.map(async (row) => {
      const key = [row.subscriber, row.match_id, row.seq, row.attempts];
      if (row.fresh && permittedEndpoint(row.endpoint)) {
        try {
          const score = row.score_after;
          const result = await sender(
            { endpoint: row.endpoint, keys: row.keys },
            JSON.stringify({
              seq: Number(row.seq),
              title: 'Wicket! ' + row.batter_id + ' is out',
              body:
                'Match ' +
                row.cycle +
                ' · ' +
                score.runs +
                '/' +
                score.wickets +
                ' after ' +
                score.overs +
                ' ov',
            }),
          );
          log?.info(
            {
              seq: row.seq,
              providerStatus: (result as { statusCode?: number })?.statusCode,
            },
            'Wicket push accepted by provider',
          );
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          log?.warn(
            { seq: row.seq, attempt: row.attempts, providerStatus: code },
            'Wicket push failed',
          );
          if (code === 404 || code === 410) {
            await pool.query('DELETE FROM wicket_subscriptions WHERE id=$1', [
              row.subscriber,
            ]);
            return;
          }
          if (row.attempts < 3 && (!code || code >= 500)) return;
        }
      }
      await pool.query(
        'DELETE FROM wicket_queue WHERE subscriber=$1 AND match_id=$2 AND seq=$3 AND attempts=$4',
        key,
      );
    }),
  );
  return rows.length;
}
export function startPush(app: FastifyInstance, pool: Pool) {
  if (!configured()) return;
  let active = false,
    cleanAt = 0;
  const timer = setInterval(async () => {
    if (active) return;
    active = true;
    try {
      if (Date.now() >= cleanAt) {
        await pool.query(
          'DELETE FROM wicket_subscriptions WHERE expires_at<=now()',
        );
        cleanAt = Date.now() + 60000;
      }
      await deliverWickets(pool, send, 'demo', app.log);
    } catch {
      app.log.warn('Wicket notifications delayed');
    } finally {
      active = false;
    }
  }, 750);
  app.addHook('preClose', async () => {
    clearInterval(timer);
  });
}
