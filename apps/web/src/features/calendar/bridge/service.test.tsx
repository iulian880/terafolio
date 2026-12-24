import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CalendarCommand, CLIENT_DEFAULTS, uuid7, type CalendarEvent } from '@terafolio/shared';
import { vault } from '../../../local/vault';
import { createAppointmentRecord } from '../../../local/appointments';
import { localDb, wipeLocal } from '../../../local/db';
import { selectAppointments, useEntities } from '../../../local/entities';
import { saveQueue } from '../../../local/save-queue';
import { todayIsoDate } from '../../../local/numbering';
import { useSyncStatus } from '../../../sync/status';
import { BridgeSheet } from './BridgeControl';
import { runBridge, startCalendarSync, useBridge } from './service';
import { keyFor, openStorage } from './storage';

const apple = {
  provider: 'apple',
  op: 'connect',
  email: 'synthetic@example.test',
  password: 'aaaa-bbbb-cccc-dddd',
} as const;
const connect = () => runBridge('apple', { type: 'connect', command: apple });
const disconnect = () => runBridge('apple', { type: 'disconnect' });
const googleConnect = () =>
  runBridge('google', {
    type: 'connect',
    command: { op: 'connect', provider: 'google', code: 'synthetic', verifier: 'a'.repeat(43) },
  });
const reply = (body: unknown) => new Response(JSON.stringify(body));
const owner = 'synthetic-calendar';
const events = new Map<string, CalendarEvent>();
const eventCalendars = new Map<string, string>();
const calls: CalendarCommand[] = [];
const originalCalendar = 'synthetic@group.calendar.google.com';
let googleId = originalCalendar;
let config: unknown = { clientId: null };
async function fakeApi(url: RequestInfo | URL, init?: RequestInit) {
  if (url === '/api/calendar/config') return reply(config);
  if (
    url !== '/api/calendar/sync' ||
    init?.redirect !== 'error' ||
    new Headers(init.headers).get('X-Terafolio-User') !== owner
  )
    throw Error('unexpected request');
  const cmd = CalendarCommand.parse(JSON.parse(String(init.body)));
  calls.push(cmd);
  if (cmd.op === 'connect')
    return reply(
      cmd.provider === 'google'
        ? { kind: 'connected', calendar: googleId, refreshToken: 'synthetic-token' }
        : { kind: 'connected', calendar: 'synthetic-calendar' },
    );
  if (cmd.op === 'disconnect') return reply({ kind: 'disconnected' });
  const scope =
    cmd.provider === 'apple' ? 'apple:' + cmd.email + ':' + cmd.calendar : 'google:' + cmd.calendar;
  const a = cmd.action;
  if (a.op === 'list')
    return reply({
      kind: 'list',
      events: [...events.values()].filter((e) => eventCalendars.get(e.key) === scope),
      busy: [],
    });
  if (a.op === 'put') {
    const event = { key: a.key, start: a.start, end: a.end, etag: 'E' + calls.length };
    eventCalendars.set(a.key, scope);
    events.set(a.key, event);
    return reply({ kind: 'put', event });
  }
  throw Error('unexpected deletion');
}
let stop: (() => void) | undefined;
beforeEach(async () => {
  events.clear();
  eventCalendars.clear();
  calls.length = 0;
  config = { clientId: null };
  googleId = originalCalendar;
  vi.stubGlobal('fetch', vi.fn(fakeApi));
  await vault.unlock({ userId: owner, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useSyncStatus.setState({ state: 'idle', lastSyncAt: Date.now(), pending: 0, oversized: false });
  const clientId = uuid7();
  useEntities.getState().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AC',
    startDate: '2026-03-01',
  });
  createAppointmentRecord({ clientId, date: todayIsoDate(), startTime: '10:00' });
  await saveQueue.flush();
});
afterEach(async () => {
  stop?.();
  stop = undefined;
  await act(async () => vault.lock());
  await wipeLocal();
  useSyncStatus.setState(useSyncStatus.getInitialState(), true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('device calendar connection', () => {
  it('stores no plain credentials, drops them on disconnect and reuses the iCloud map on reconnect', async () => {
    await connect();
    expect(useBridge.getState().apple).toMatchObject({
      connected: true,
      working: false,
      result: { pushed: 1 },
    });
    const key = Array.from(events.keys())[0];
    const stored = JSON.stringify(await localDb.meta.toArray());
    expect(stored).not.toContain(apple.email);
    expect(stored).not.toContain(apple.password);
    expect(JSON.stringify(useBridge.getState())).not.toContain(apple.password);
    await disconnect();
    expect(await localDb.meta.get(keyFor('apple'))).toBeUndefined();
    expect(useBridge.getState().apple.connected).toBe(false);
    const archive = keyFor('apple') + ':history';
    const raw = await localDb.meta.get(archive);
    const decoded = JSON.stringify(
      await vault.openPrivate(archive + ':' + vault.deviceId, JSON.parse(String(raw?.value))),
    );
    expect(decoded).not.toContain(apple.password);
    expect(decoded).not.toContain(apple.email);
    expect(decoded).toContain(key);
    await connect();
    expect(useBridge.getState().apple.result?.pushed).toBe(0);
    expect(events.size).toBe(1);
    await disconnect();
    await runBridge('apple', {
      type: 'connect',
      command: { ...apple, email: 'other@example.test' },
    });
    expect(useBridge.getState().apple.result?.pushed).toBe(1);
    expect(events.size).toBe(2);
  });
  it('prevents stale writes after a disconnect or account change', async () => {
    await connect();
    const store = await openStorage('apple', () => true);
    const old = await store.load();
    await disconnect();
    await expect(store.persist(old)).rejects.toThrow('stale');
    expect(await localDb.meta.get(keyFor('apple'))).toBeUndefined();
    const count = calls.length;
    await localDb.meta.put({ key: 'userId', value: 'other' });
    await connect();
    expect(calls).toHaveLength(count);
    expect(useBridge.getState().apple.connected).toBe(false);
  });
  it('aborts in-flight traffic and clears all visible state when the vault locks', async () => {
    await connect();
    let request: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const signal = init?.signal;
        if (!signal) throw Error('missing signal');
        request = signal;
        return new Promise<Response>((_, reject) =>
          signal.addEventListener('abort', () => reject(Error('aborted')), { once: true }),
        );
      }),
    );
    const task = runBridge('apple');
    await waitFor(() => expect(request).toBeDefined());
    await vault.lock();
    expect(request?.aborted).toBe(true);
    await task;
    expect(useBridge.getState().apple).toEqual({ connected: false, working: false });
  });
  it('waits for the first replica sync and throttles failed automatic requests across visibility events', async () => {
    useSyncStatus.setState({ lastSyncAt: null });
    await connect();
    expect(calls).toHaveLength(1);
    const network = vi.fn(async () => reply({ kind: 'failure', reason: 'unavailable' }));
    vi.stubGlobal('fetch', network);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    stop = startCalendarSync();
    useSyncStatus.setState({ lastSyncAt: Date.now() });
    expect(network).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(useBridge.getState().apple.error).toBeTruthy());
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('online'));
    await runBridge('apple', { type: 'sync' }, true);
    expect(network).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(useBridge.getState().apple.working).toBe(false));
    await runBridge('apple');
    expect(network).toHaveBeenCalledTimes(2);
  });
  it('starts the first sync as soon as a vault refresh that interrupted it has finished', async () => {
    useSyncStatus.setState({ state: 'offline' });
    await connect();
    expect(useBridge.getState().apple).toMatchObject({ connected: true, syncedAt: undefined });
    stop = startCalendarSync();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
        useSyncStatus.setState({ state: 'syncing' });
        return fakeApi(url, init);
      }),
    );
    await waitFor(() => expect(useBridge.getState().apple.working).toBe(false));
    useSyncStatus.setState({ state: 'idle' });
    await waitFor(() => expect(calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(useBridge.getState().apple.working).toBe(false), { timeout: 3000 });
    expect(useBridge.getState().apple.syncedAt).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(fakeApi));
    useSyncStatus.setState({ state: 'idle' });
    await waitFor(() => expect(useBridge.getState().apple.syncedAt).toBeDefined());
  });
  it('applies a proposed time even when a vault refresh starts in the middle of it', async () => {
    await connect();
    const [event] = events.values();
    if (!event) throw Error('missing event');
    const later = (time: string) => new Date(Date.parse(time) + 3600000).toISOString();
    events.set(event.key, {
      ...event,
      start: later(event.start),
      end: later(event.end),
      etag: 'moved',
    });
    await runBridge('apple');
    const suggestion = useBridge.getState().apple.result?.suggestions[0];
    if (!suggestion) throw Error('missing suggestion');
    let refreshes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const answer = await fakeApi(url, init);
        if (refreshes++ === 0) {
          useSyncStatus.setState({ state: 'syncing' });
          setTimeout(() => useSyncStatus.setState({ state: 'idle', lastSyncAt: Date.now() }), 900);
        }
        return answer;
      }),
    );
    await runBridge('apple', { type: 'resolve', suggestion, choice: 'remote' });
    expect(useBridge.getState().apple).toMatchObject({
      working: false,
      error: undefined,
      result: { suggestions: [] },
    });
    expect(selectAppointments(useEntities.getState())[0]?.data.startTime).toBe('11:00');
    expect(calls.filter((c) => c.op === 'sync' && c.action.op === 'put')).toHaveLength(1);
  });
  it('suspends a rejected credential across restarts until the user disconnects', async () => {
    await connect();
    const network = vi.fn(async () => reply({ kind: 'failure', reason: 'auth' }));
    vi.stubGlobal('fetch', network);
    await runBridge('apple');
    expect(useBridge.getState().apple.suspended).toBe(true);
    expect(useBridge.getState().apple.result).toBeUndefined();
    useBridge.setState(useBridge.getInitialState(), true);
    await runBridge('apple', { type: 'sync' }, true);
    expect(useBridge.getState().apple.suspended).toBe(true);
    await runBridge('apple');
    expect(network).toHaveBeenCalledTimes(1);
    await disconnect();
    expect(useBridge.getState().apple.suspended).toBe(false);
  });
  it('allows a Google grant and revokes it without affecting iCloud', async () => {
    await connect();
    await googleConnect();
    expect(useBridge.getState().google.connected).toBe(true);
    await runBridge('google', { type: 'disconnect' });
    expect(calls.at(-1)).toEqual({
      op: 'disconnect',
      provider: 'google',
      refreshToken: 'synthetic-token',
    });
    expect(useBridge.getState().google.connected).toBe(false);
    expect(useBridge.getState().apple.connected).toBe(true);
  });
  it('reuses Google links only for the same provider-approved calendar, retaining them on temporary failure', async () => {
    await googleConnect();
    const revoke = () => runBridge('google', { type: 'disconnect' });
    await revoke();
    expect(JSON.stringify(await localDb.meta.toArray())).not.toContain(originalCalendar);
    vi.mocked(fetch).mockResolvedValueOnce(reply({ kind: 'failure', reason: 'unavailable' }));
    await googleConnect();
    expect(useBridge.getState().google.connected).toBe(false);
    calls.length = 0;
    await googleConnect();
    expect(calls[0]).toMatchObject({ op: 'connect', previousCalendar: originalCalendar });
    expect(useBridge.getState().google.result?.pushed).toBe(0);
    expect(events.size).toBe(1);
    await revoke();
    googleId = 'different@group.calendar.google.com';
    await googleConnect();
    expect(useBridge.getState().google.result?.pushed).toBe(1);
    expect(events.size).toBe(2);
  });
});

function OpenBridge() {
  const [open, setOpen] = useState(true);
  return open ? <BridgeSheet onOpenChange={setOpen} /> : null;
}
describe('calendar control', () => {
  it.each([null, 'invalid', undefined])(
    'keeps iCloud available with incomplete Google setup (%s)',
    async (clientId) => {
      config = { clientId };
      render(<OpenBridge />);
      expect(await screen.findByText(/Google va fi disponibilă/)).toBeVisible();
      expect(screen.queryByText('Continuă cu Google')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Apple' }));
      const submit = screen.getByRole('button', { name: 'Conectează iCloud' });
      fireEvent.change(screen.getByLabelText('Adresa contului Apple'), {
        target: { value: apple.email },
      });
      fireEvent.change(screen.getByLabelText('Parolă specifică aplicației'), {
        target: { value: 'not-the-right-format' },
      });
      expect(submit).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Parolă specifică aplicației'), {
        target: { value: apple.password },
      });
      expect(submit).toBeEnabled();
      await act(async () => vault.lock());
      expect(screen.queryByLabelText('Parolă specifică aplicației')).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
});
