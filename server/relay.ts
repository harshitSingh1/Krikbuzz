import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { ChatMessage } from './chat.js';
import type { Line } from './commentary.js';

const event = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ball') }),
  z.object({ kind: z.literal('chat'), id: z.string().regex(/^\d{1,19}$/) }),
  z.object({
    kind: z.literal('line'),
    matchId: z.string().min(1).max(128),
    seq: z.number().int().positive(),
  }),
]);
const envelope = z.object({ from: z.string().uuid(), event });
type Event = z.infer<typeof event>;
type Listeners = {
  ball: () => void;
  chat: (value: ChatMessage) => void;
  line: (value: Line) => void;
};

export function attachRelay(
  app: FastifyInstance,
  pool: Pool,
  local: Listeners,
  url = process.env.REDIS_URL,
  channel = process.env.REDIS_CHANNEL || 'krikbuzz:v1',
) {
  const instance = randomUUID();
  const counts = {
    publishedBalls: 0,
    receivedBalls: 0,
    receivedChat: 0,
    receivedLines: 0,
  };
  let subscribed = false,
    closed = false;
  const options = {
    url,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 512,
    socket: { connectTimeout: 2500 },
  };
  const publisher = url ? createClient(options) : undefined;
  const subscriber = publisher?.duplicate();
  app.get('/api/realtime', async () => ({
    instance,
    mode: !publisher
      ? 'local'
      : publisher.isReady && subscriber?.isReady && subscribed
        ? 'redis'
        : 'degraded',
    ...counts,
  }));
  // No socket writes from a Redis ball frame. The ordered pump reads committed rows.
  async function receive(raw: string) {
    if (closed || raw.length > 1024) return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = envelope.safeParse(value);
    if (!parsed.success || parsed.data.from === instance) return;
    const msg = parsed.data.event;
    if (msg.kind === 'ball') {
      counts.receivedBalls++;
      local.ball();
      return;
    }
    // Only IDs travel over Redis. Resolve approved chat and verified lines in our DB.
    if (msg.kind === 'chat') {
      const {
        rows: [chat],
      } = await pool.query(
        `SELECT c.id::text AS id,c.match_id AS "matchId",c.user_id AS "userId",u.name,c.text,c.created_at AS "createdAt"
       FROM chat c JOIN users u ON u.id=c.user_id WHERE c.id=$1`,
        [msg.id],
      );
      if (chat && !closed) {
        counts.receivedChat++;
        local.chat(chat);
      }
    } else {
      const {
        rows: [line],
      } = await pool.query(
        'SELECT line FROM commentary WHERE match_id=$1 AND seq=$2',
        [msg.matchId, msg.seq],
      );
      if (line && !closed) {
        counts.receivedLines++;
        local.line({ matchId: msg.matchId, ballSeq: msg.seq, line: line.line });
      }
    }
  }
  function send(event: Event) {
    if (closed || !publisher?.isReady) return;
    void publisher
      .publish(channel, JSON.stringify({ from: instance, event }))
      .then(() => {
        if (event.kind === 'ball') counts.publishedBalls++;
      })
      .catch(() => app.log.warn('Redis publication failed'));
  }
  const ball = () => {
    local.ball();
    send({ kind: 'ball' });
  };
  const chat = (m: ChatMessage) => {
    local.chat(m);
    send({ kind: 'chat', id: m.id });
  };
  const line = (l: Line) => {
    local.line(l);
    send({ kind: 'line', matchId: l.matchId, seq: l.ballSeq });
  };
  app.server.on('krik:ball', ball);
  app.server.on('krik:chat', chat);
  app.server.on('krik:line', line);
  if (publisher && subscriber) {
    let lastWarning = 0;
    const warn = () => {
      if (Date.now() - lastWarning > 30000) {
        app.log.warn('Redis unavailable. Ball replay remains active.');
        lastWarning = Date.now();
      }
    };
    publisher.on('error', warn);
    subscriber.on('error', warn);
    subscriber.on('ready', local.ball);
    void publisher.connect().catch(warn);
    void subscriber
      .connect()
      .then(async () => {
        if (closed) return;
        await subscriber.subscribe(channel, (raw) => {
          void receive(raw).catch(() =>
            app.log.warn('Remote event lookup failed'),
          );
        });
        subscribed = true;
      })
      .catch(warn);
  }
  app.addHook('preClose', async () => {
    closed = true;
    app.server.off('krik:ball', ball);
    app.server.off('krik:chat', chat);
    app.server.off('krik:line', line);
    for (const client of [publisher, subscriber])
      if (client?.isOpen) client.destroy();
  });
  return ball;
}
