import 'fake-indexeddb/auto';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { b64u } from '@terafolio/shared';
import { vault } from '../../../local/vault';
import { wipeLocal } from '../../../local/db';
import { beginGoogle, deliverGoogleCallback } from './oauth';
import { GoogleReturn } from './GoogleReturn';

const client = 'public-test.apps.googleusercontent.com';
const close = vi.fn();
const replace = vi.fn();
class Channel {
  static channels = new Set<Channel>();
  constructor(readonly name: string) {
    Channel.channels.add(this);
  }
  onmessage?: (event: { data: unknown }) => void;
  close() {
    Channel.channels.delete(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.channels)
      if (other !== this && other.name === this.name) {
        queueMicrotask(() => {
          if (Channel.channels.has(other)) other.onmessage?.({ data });
        });
      }
  }
}
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('BroadcastChannel', Channel);
  vi.spyOn(window, 'open').mockReturnValue({ close, location: { replace } } as unknown as Window);
  vi.spyOn(window, 'close').mockImplementation(() => {});
  await vault.unlock({ userId: 'oauth-test', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
});
afterEach(async () => {
  await vault.lock();
  await wipeLocal();
  history.replaceState(null, '', '/');
  Channel.channels.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Google calendar authorization', () => {
  it('exchanges a single callback with matching state, removes sensitive URL parameters and keeps the verifier local', async () => {
    const started = beginGoogle(client, new AbortController().signal);
    await waitFor(() => expect(replace).toHaveBeenCalledOnce());
    const target = new URL(String(replace.mock.calls[0]?.[0]));
    const params = target.searchParams;
    const state = params.get('state');
    expect(target.origin).toBe('https://accounts.google.com');
    expect(params.get('scope')).toBe('https://www.googleapis.com/auth/calendar.app.created');
    expect(params.get('redirect_uri')).toBe(location.origin + '/calendar/google');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(state).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    const other = new Channel('tf-oauth-' + state);
    other.postMessage({ state: 'mismatched', code: 'wrong' });
    other.close();
    history.replaceState(null, '', '/calendar/google?state=' + state + '&code=synthetic-code');
    render(
      <StrictMode>
        <GoogleReturn />
      </StrictMode>,
    );
    const result = await started;
    expect(result).toMatchObject({ provider: 'google', op: 'connect', code: 'synthetic-code' });
    expect(target.href).not.toContain(result.verifier);
    const expected = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(result.verifier),
    );
    expect(params.get('code_challenge')).toBe(b64u.encode(new Uint8Array(expected)));
    expect(location.search).toBe('');
    expect(close).toHaveBeenCalled();
    await waitFor(() => expect(Channel.channels.size).toBe(0));
  });
  it('closes the prompt and listener immediately when the vault locks', async () => {
    const task = expect(beginGoogle(client, new AbortController().signal)).rejects.toThrow(
      'cancel',
    );
    await waitFor(() => expect(replace).toHaveBeenCalledOnce());
    await vault.lock();
    await task;
    expect(close).toHaveBeenCalledOnce();
    expect(Channel.channels.size).toBe(0);
  });
  it('handles malformed responses and a blocked popup without attempting authorization', async () => {
    const show = vi.fn();
    deliverGoogleCallback({ state: 'invalid', code: 'unused' }, show);
    expect(show).toHaveBeenCalledOnce();
    expect(Channel.channels.size).toBe(0);
    await expect(beginGoogle('invalid', new AbortController().signal)).rejects.toThrow('disabled');
    expect(window.open).not.toHaveBeenCalled();
    vi.mocked(window.open).mockReturnValue(null);
    await expect(beginGoogle(client, new AbortController().signal)).rejects.toThrow('popup');
    expect(replace).not.toHaveBeenCalled();
  });
});
