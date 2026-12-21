import { setTimeout as pause } from 'node:timers/promises';

export class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly retryMs = 0,
  ) {
    super(
      status
        ? 'Gemini HTTP ' + status
        : 'Gemini connection failed or timed out',
    );
  }
}
function retryDelay(value: string | null) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}
// A single overall deadline bounds interactive requests. Do not retry permanent errors.
export async function gemini(
  url: string,
  options: RequestInit,
  timeout: number,
) {
  const deadline = Date.now() + timeout;
  let error = new ProviderError(0);
  for (let attempt = 0; attempt < 3; attempt++) {
    const left = deadline - Date.now();
    if (left < 200) break;
    try {
      const result = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(left),
      });
      if (result.ok) return result;
      error = new ProviderError(
        result.status,
        retryDelay(result.headers.get('retry-after')),
      );
      await result.body?.cancel().catch(() => {});
      if (![408, 429, 500, 502, 503, 504].includes(result.status)) break;
    } catch {
      error = new ProviderError(0);
    }
    const delay = Math.max(
      error.retryMs,
      400 * 2 ** attempt + Math.floor(Math.random() * 200),
    );
    if (attempt === 2 || Date.now() + delay + 200 >= deadline) break;
    await pause(delay);
  }
  throw error;
}
