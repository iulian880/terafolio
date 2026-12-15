import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { listAudit, listSessions, revokeOtherSessions, revokeSession } from './account-api';

let window: EventTarget;

function respond(status: number, body: unknown) {
  window = new EventTarget();
  vi.stubGlobal('window', window);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('account-api', () => {
  it.each([
    ['listSessions', () => listSessions()],
    ['listAudit', () => listAudit()],
    ['revokeSession', () => revokeSession('x')],
    ['revokeOtherSessions', () => revokeOtherSessions()],
  ])('%s signals an expired or revoked session to the app shell', async (_name, call) => {
    respond(401, { error: 'unauthorized' });
    const expired = vi.fn();
    window.addEventListener('dc-unauthorized', expired);
    try {
      await expect(call()).rejects.toBeInstanceOf(ApiError);
      expect(expired).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('dc-unauthorized', expired);
    }
  });

  it('does not signal expiry for other errors', async () => {
    respond(429, { error: 'rate_limited' });
    const expired = vi.fn();
    window.addEventListener('dc-unauthorized', expired);
    try {
      await expect(listSessions()).rejects.toBeInstanceOf(ApiError);
      expect(expired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('dc-unauthorized', expired);
    }
  });
});
