import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, LEGAL_VERSION, b64u, uuid7 } from '@terafolio/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hadAccountHere, markHadAccount } from '../../local/had-account';
import { api } from '../../api/client';
import { localDb, wipeLocal } from '../../local/db';
import { useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { onRemoteLock } from '../../lock/broadcast';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { AuthGate } from '../auth/AuthGate';
import { accountDeleted, useSession } from '../auth/auth-state';
import { DeleteAccountScreen } from './DeleteAccountScreen';
import { HelpScreen } from './HelpScreen';
import { ServerViewScreen } from './ServerViewScreen';
import { MeResponse } from '@terafolio/shared';

const a = t.account;
const USER_ID = '0193b0c0-0000-7000-8000-00000000abcd';
const ME = {
  userId: USER_ID,
  email: 'terapeut@exemplu.ro',
  stage: 'full',
  emailVerified: true,
  totpEnabled: true,
  recoverySet: true,
  kdfSalt: b64u.encode(new Uint8Array(16).fill(3)),
  kdfParams: { alg: 'argon2id', m: 1024, t: 1, p: 1 },
  pendingTotpReset: null,
  termsVersion: LEGAL_VERSION,
};

type Call = { method: string; path: string; body?: string };
let calls: Call[];
let deleteStatus: number;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(async () => {
  calls = [];
  deleteStatus = 204;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'https://test.local').pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, path, body: init?.body ? String(init.body) : undefined });
    if (path === '/api/auth/me') return json(ME);
    if (path === '/api/account' && method === 'DELETE') {
      return deleteStatus === 204
        ? new Response(null, { status: 204 })
        : json({ error: 'invalid_credentials' }, deleteStatus);
    }
    return json({ error: 'not_found' }, 404);
  });
  await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await localDb.meta.bulkPut([
    { key: 'userId', value: USER_ID },
    { key: 'sessionUserId', value: USER_ID },
  ]);
  useEntities.getState().create('client', uuid7(), {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'DL',
    startDate: '2026-03-01',
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  clearToasts();
  if (vault.isUnlocked()) await vault.lock();
  await wipeLocal();
  useEntities.getState().reset();
});

function renderDelete() {
  render(
    <MemoryRouter>
      <ToastRegion />
      <DeleteAccountScreen />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe('DeleteAccountScreen', () => {
  it('explains the consequences and enables deletion only with password and ȘTERG', async () => {
    const user = renderDelete();
    expect(screen.getByText(a.consequences)).toBeVisible();
    const button = screen.getByRole('button', { name: a.deleteAction });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText(a.passwordLabel), 'parola-contului-mea');
    await user.type(screen.getByLabelText(a.confirmLabel), 'STERGE');
    expect(button).toBeDisabled();
    await user.clear(screen.getByLabelText(a.confirmLabel));
    await user.type(screen.getByLabelText(a.confirmLabel), 'sterg');
    expect(button).toBeEnabled();
  });

  it('deletes the account, wipes this device and goes to the landing page', async () => {
    markHadAccount();
    const user = renderDelete();
    await user.type(screen.getByLabelText(a.passwordLabel), 'parola-contului-mea');
    await user.type(screen.getByLabelText(a.confirmLabel), 'ȘTERG');
    await user.click(screen.getByRole('button', { name: a.deleteAction }));

    await waitFor(() => expect(useSession.getState().route).toBe('/bun-venit'));
    expect(hadAccountHere()).toBe(false);
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.path).toBe('/api/account');
    const body = JSON.parse(del?.body ?? '{}') as { authKey: string; confirmation: string };
    expect(body.confirmation).toBe('ȘTERG');
    expect(b64u.decode(body.authKey)).toHaveLength(32);
    expect(JSON.stringify(calls)).not.toContain('parola-contului-mea');
    expect(vault.isUnlocked()).toBe(false);
    expect(await localDb.records.count()).toBe(0);
    expect(await localDb.meta.get('userId')).toBeUndefined();
    expect(await screen.findByText(a.deletedToast)).toBeVisible();
  });

  it('keeps everything on a wrong password', async () => {
    deleteStatus = 401;
    const user = renderDelete();
    await user.type(screen.getByLabelText(a.passwordLabel), 'parola-gresita-123');
    await user.type(screen.getByLabelText(a.confirmLabel), 'ȘTERG');
    await user.click(screen.getByRole('button', { name: a.deleteAction }));
    expect(await screen.findByText(t.errors.invalid_credentials)).toBeVisible();
    expect(vault.isUnlocked()).toBe(true);
    expect(useEntities.getState().records.size).toBe(1);
  });
});

describe('account deleted elsewhere', () => {
  /** The app opens in this browser, whose session belonged to the account that is gone. */
  function start() {
    vi.stubGlobal('fetch', async () => json({ error: 'account_deleted' }, 401));
    useSession.setState({ route: '', me: null });
    return render(
      <MemoryRouter>
        <ToastRegion />
        <Routes>
          <Route element={<AuthGate />}>
            <Route path="*" element={<p>{t.app.name}</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }

  it('a 401 account_deleted from any API call raises tf-account-deleted', async () => {
    vi.stubGlobal('fetch', async () => json({ error: 'account_deleted' }, 401));
    const seen = vi.fn();
    window.addEventListener('tf-account-deleted', seen);
    await expect(api.get('/auth/me', MeResponse)).rejects.toMatchObject({
      code: 'account_deleted',
    });
    window.removeEventListener('tf-account-deleted', seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('accountDeleted() locks and wipes local data even with unsynced edits', async () => {
    await localDb.records.put({ id: 'x', seq: 0, dirty: 1 } as never);
    await accountDeleted();
    expect(vault.isUnlocked()).toBe(false);
    expect(await localDb.records.count()).toBe(0);
    expect(useSession.getState().route).toBe('/bun-venit');
  });

  it('a device where the app was closed drops its data at the next start, and says so once', async () => {
    markHadAccount();
    await vault.lock();
    const first = start();
    expect(await screen.findByText(a.deletedToast)).toBeVisible();
    expect(useSession.getState().route).toBe('/bun-venit');
    for (const table of localDb.tables) expect(await table.count()).toBe(0);
    first.unmount();
    clearToasts();
    // The server says the same until somebody signs in here again.
    start();
    await screen.findByText(t.app.name);
    expect(useSession.getState().route).toBe('/bun-venit');
    expect(screen.queryByText(a.deletedToast)).toBeNull();
  });

  it('locks the other tabs once, and leaves them alone when nothing is left here', async () => {
    await vault.lock();
    const other = 'another tab';
    const locked = vi.fn();
    const off = onRemoteLock(locked, other);
    start();
    await vi.waitFor(() => expect(locked).toHaveBeenCalledOnce());
    await screen.findByText(t.app.name);
    // The other tab drops its data too, which locks this one: it starts again, with the same answer
    // from the server. If it told the other tab every time, the two would never stop.
    const answers = vi.fn(async () => json({ error: 'account_deleted' }, 401));
    vi.stubGlobal('fetch', answers);
    const channel = new BroadcastChannel('terafolio-lock');
    channel.postMessage({ type: 'lock', tab: other });
    await vi.waitFor(() => expect(answers).toHaveBeenCalledOnce());
    await screen.findByText(t.app.name);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(locked).toHaveBeenCalledOnce();
    expect(answers).toHaveBeenCalledOnce();
    channel.close();
    off();
  });
});

describe('accountDeleted() runs once', () => {
  it('concurrent calls share one wipe and only the first reports it', async () => {
    const results = await Promise.all([accountDeleted(), accountDeleted()]);
    expect(results).toEqual([true, false]);
    expect(await localDb.records.count()).toBe(0);
    expect(await accountDeleted()).toBe(false);
    await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    expect(await accountDeleted()).toBe(true);
  });
});

describe('ServerViewScreen', () => {
  it('lists what the server can see without any network call', () => {
    render(
      <MemoryRouter>
        <ServerViewScreen />
      </MemoryRouter>,
    );
    for (const item of t.serverView.items) expect(screen.getByText(item)).toBeVisible();
    expect(screen.getByText(t.serverView.operatorBackups)).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('mentions the record of accepted documents and does not call the database backups encrypted', () => {
    expect(t.serverView.items.some((item) => item.includes('documentelor legale'))).toBe(true);
    expect(t.serverView.items.some((item) => item.includes('Jurnalele tehnice'))).toBe(true);
    // The daily database dumps are plain pg_dump files: only the clinical content inside is encrypted.
    expect(t.serverView.operatorBackups).not.toContain('sunt criptate');
    expect(t.serverView.operatorBackups).toContain('conținutul clinic');
  });

  it('says what an invitation leaves on the server and what a calendar sync sends through it', () => {
    const portal = t.serverView.items.find((item) => item.includes('portalul pacientului'));
    expect(portal).toContain('data expirării');
    expect(portal).toContain('nu cunoaște linkul sau codul de acces');
    const calendar = t.serverView.items.find((item) => item.includes('Google sau Apple'));
    expect(calendar).toContain('codul clientului');
    expect(calendar).toContain('Nu le păstrăm');
    expect(calendar).toContain('adresa contului Apple');
    // Codes and appointments stay unseen only as long as no outside calendar is connected.
    expect(t.serverView.never).toContain('Fără sincronizarea cu Google sau Apple');
  });

  it('says what is counted for this account and that the administrator sees it', () => {
    const use = t.serverView.items.find((item) => item.includes('numărul autentificărilor'));
    expect(use).toContain('timpul total');
    expect(use).toContain('spațiul ocupat');
    expect(use).toContain('Administratorul');
    const code = t.serverView.items.find((item) => item.startsWith('Codul de recuperare'));
    expect(code).toContain('numai dacă bifezi');
    expect(code).toContain('Dacă nu bifezi, codul nu ajunge la server');
  });

  it('is not contradicted by the help page, which leads to the part about these data', () => {
    render(
      <MemoryRouter>
        <HelpScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText(/câte autentificări are contul tău/)).toHaveTextContent('în total');
    expect(screen.getByRole('link', { name: 'Cum folosim aceste date' })).toHaveAttribute(
      'href',
      '/confidentialitate#date',
    );
  });

  it('warns before deletion that the events sent to an outside calendar stay there', () => {
    expect(a.consequences).toContain('calendarul Google sau Apple rămân acolo');
  });
});
