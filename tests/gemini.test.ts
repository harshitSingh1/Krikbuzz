import { it, expect, vi, afterEach } from 'vitest';
import { gemini } from '../server/gemini.js';
afterEach(() => vi.unstubAllGlobals());
it('recovers from a transient Gemini 503', async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal('fetch', mock);
  expect((await gemini('https://example.invalid', {}, 4000)).ok).toBe(true);
  expect(mock).toHaveBeenCalledTimes(2);
});
it.each([403, 429])('avoids retry storms on HTTP %s', async (status) => {
  const mock = vi
    .fn()
    .mockResolvedValue(
      new Response(null, { status, headers: { 'Retry-After': '60' } }),
    );
  vi.stubGlobal('fetch', mock);
  await expect(
    gemini('https://example.invalid', {}, 4000),
  ).rejects.toMatchObject({ status, retryMs: 60000 });
  expect(mock).toHaveBeenCalledTimes(1);
});
it('does not immediately repeat a 429 without retry headers', async () => {
  const mock = vi.fn(async () => new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', mock);
  await expect(
    gemini('https://example.invalid', {}, 4000),
  ).rejects.toMatchObject({ status: 429 });
  expect(mock).toHaveBeenCalledTimes(1);
});
