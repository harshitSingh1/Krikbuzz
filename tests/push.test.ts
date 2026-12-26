import { it, expect, vi } from 'vitest';
import {
  sendNotification,
  generateVAPIDKeys,
  generateRequestDetails,
} from 'web-push';
import { randomBytes } from 'node:crypto';
import { permittedEndpoint, deliverWickets } from '../server/push.js';
import { createApp } from '../server/app.js';
import { database } from '../server/database.js';
import { tick } from '../server/tick.js';

vi.mock('web-push', async (importOriginal) => ({
  ...(await importOriginal<typeof import('web-push')>()),
  sendNotification: vi.fn(),
}));
it('limits push destinations to supported HTTPS services', () => {
  for (const url of [
    'https://localhost/send',
    'https://fcm.googleapis.com.other.example/send',
    'https://fcm.googleapis.com:9000/send',
    'http://fcm.googleapis.com/send',
    'https://foo@fcm.googleapis.com/a',
  ])
    expect(permittedEndpoint(url)).toBe(false);
  expect(permittedEndpoint('https://fcm.googleapis.com/fcm/send/example')).toBe(
    true,
  );
});
it('requires a fan, sends once under contention and revokes a device', async () => {
  const vapid = generateVAPIDKeys();
  vi.stubEnv('VAPID_PRIVATE_KEY', vapid.privateKey);
  vi.stubEnv('VAPID_PUBLIC_KEY', vapid.publicKey);
  const pool = database(),
    app = createApp(pool),
    id = crypto.randomUUID();
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + id,
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: generateVAPIDKeys().publicKey,
    },
  };
  let uid;
  try {
    const route = '/api/push/subscribe';
    expect((await app.inject('/api/push/key')).json()).toEqual({
      publicKey: vapid.publicKey,
    });
    expect(
      (await app.inject({ method: 'POST', url: route, payload: sub }))
        .statusCode,
    ).toBe(401);
    const { user, token } = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: {
          name: 'Push fan',
          email: id + '@example.com',
          password: crypto.randomUUID(),
        },
      })
    ).json();
    uid = user.id;
    const headers = { authorization: 'Bearer ' + token };
    for (let n = 0; n < 2; n++)
      expect(
        (
          await app.inject({
            method: 'POST',
            url: route,
            headers,
            payload: sub,
          })
        ).statusCode,
      ).toBe(200);
    const check = async (payload = sub) =>
      (
        await app.inject({ method: 'POST', url: '/api/push/status', payload })
      ).json();
    expect(Date.parse((await check()).expiresAt)).toBeGreaterThan(Date.now());
    expect(
      await check({
        ...sub,
        keys: { ...sub.keys, auth: randomBytes(16).toString('base64url') },
      }),
    ).toEqual({ expiresAt: null });
    const testId = crypto.randomUUID();
    const testPush = (background = false) =>
      app.inject({
        method: 'POST',
        url: '/api/push/test',
        payload: { ...sub, testId, background },
      });
    const provider = vi.mocked(sendNotification);
    provider
      .mockResolvedValueOnce({ statusCode: 201, headers: {}, body: '' })
      .mockRejectedValueOnce({ statusCode: 403 });
    const started = Date.now();
    expect((await testPush(true)).json()).toEqual({
      accepted: true,
      providerStatus: 201,
    });
    expect(Date.now() - started).toBeGreaterThanOrEqual(5900);
    expect(JSON.parse(String(provider.mock.calls[0][1]))).toMatchObject({
      testId,
      title: 'Krikbuzz • Test alert',
    });
    expect((await testPush()).json()).toEqual({
      error: 'PUSH_FAILED',
      providerStatus: 403,
    });
    await pool.query('INSERT INTO matches(id) VALUES($1)', [id]);
    await tick(pool, id, 'W', true);
    await pool.query(
      'INSERT INTO wicket_queue(subscriber,match_id,seq) SELECT id,$1,1 FROM wicket_subscriptions WHERE user_id=$2',
      [id, uid],
    );
    const send = vi.fn(async () => {});
    await Promise.all([
      deliverWickets(pool, send, id),
      deliverWickets(pool, send, id),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(sub, expect.stringContaining('0/1'));
    const req = generateRequestDetails(sub, 'Wicket!', {
      vapidDetails: { subject: 'https://example.com', ...vapid },
      TTL: 30,
    });
    expect(req.body?.length).toBeGreaterThan(7);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/push/unsubscribe',
          payload: sub,
        })
      ).statusCode,
    ).toBe(204);
    expect((await testPush()).statusCode).toBe(410);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(await check()).toEqual({ expiresAt: null });
    expect(
      (
        await pool.query(
          'SELECT id FROM wicket_subscriptions WHERE user_id=$1',
          [uid],
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    try {
      await pool.query('DELETE FROM sessions WHERE user_id=$1', [uid]);
      await pool.query('DELETE FROM users WHERE id=$1', [uid]);
      for (const t of ['balls', 'overs'])
        await pool.query('DELETE FROM ' + t + ' WHERE match_id=$1', [id]);
      await pool.query('DELETE FROM matches WHERE id=$1', [id]);
    } finally {
      await pool.end();
    }
  }
}, 20000);
