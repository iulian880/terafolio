import { afterEach, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { api, NetworkError } from './client';
afterEach(() => {
  vi.unstubAllGlobals();
});
it('validates successful responses and handles 204', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ a: 5 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  await expect(api.get('/auth/me', z.object({ a: z.string() }))).rejects.toThrow();
  await api.post('/auth/logout', {}, z.void());
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/auth/logout',
    expect.objectContaining({ credentials: 'same-origin', method: 'POST' }),
  );
});
it('distinguishes server errors from network outages', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: 'rate_limited', retryAfterSec: 42 }, { status: 429 }),
      )
      .mockRejectedValueOnce(new TypeError()),
  );
  await expect(api.get('/x', z.void())).rejects.toMatchObject({
    status: 429,
    code: 'rate_limited',
    retryAfterSec: 42,
  });
  await expect(api.get('/x', z.void())).rejects.toBeInstanceOf(NetworkError);
});
