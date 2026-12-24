import { afterEach, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { api, apiDelete, bindAccount, NetworkError, submit } from './client';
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
it('names the account in the older header too, for a server that was taken back a version', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  await api.get('/sync/pull', z.void(), { 'X-Terafolio-User': 'u-a' });
  await api.get('/legal', z.void());
  const sent = fetch.mock.calls.map(
    (call) => (call as unknown as [string, RequestInit])[1].headers,
  );
  expect(sent).toEqual([{ 'X-Terafolio-User': 'u-a', 'X-DC-User': 'u-a' }, undefined]);
});
it('scopes the account, session and audit routes to the bound user', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  bindAccount(() => 'u-a');
  try {
    await api.get('/auth/sessions', z.void());
    await submit('/auth/sessions/abc/revoke');
    await submit('/auth/sessions/revoke-others');
    await api.get('/audit', z.void());
    await apiDelete('/account', {}, z.void());
    await api.get('/accounting', z.void());
  } finally {
    bindAccount(() => null);
  }
  const sent = fetch.mock.calls.map((call) => {
    const [url, init] = call as unknown as [string, RequestInit];
    return [url, (init.headers as Record<string, string> | undefined)?.['X-Terafolio-User']];
  });
  expect(sent).toEqual([
    ['/api/auth/sessions', 'u-a'],
    ['/api/auth/sessions/abc/revoke', 'u-a'],
    ['/api/auth/sessions/revoke-others', 'u-a'],
    ['/api/audit', 'u-a'],
    ['/api/account', 'u-a'],
    ['/api/accounting', undefined],
  ]);
});
it('reports a lost live stream only once the browser stops retrying it', () => {
  class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    static last: FakeEventSource;
    readyState = FakeEventSource.CONNECTING;
    listeners = new Map<string, ((e: Event) => void)[]>();
    constructor() {
      FakeEventSource.last = this;
    }
    addEventListener(type: string, fn: (e: Event) => void) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
    }
    close() {}
    emit(type: string) {
      for (const fn of this.listeners.get(type) ?? []) fn(new Event(type));
    }
  }
  vi.stubGlobal('EventSource', FakeEventSource);
  const lost = vi.fn();
  const off = api.events(() => {}, lost);
  // Offline: the browser keeps retrying, each failed attempt fires `error` while connecting.
  FakeEventSource.last.emit('error');
  FakeEventSource.last.emit('error');
  expect(lost).not.toHaveBeenCalled();
  // Revoked session or deleted account: the retry gets 401 and the stream closes for good.
  FakeEventSource.last.readyState = FakeEventSource.CLOSED;
  FakeEventSource.last.emit('error');
  expect(lost).toHaveBeenCalledTimes(1);
  off();
});
