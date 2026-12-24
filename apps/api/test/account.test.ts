import { randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  AuditListResponseSchema,
  RevokeOthersResponseSchema,
  SessionsListResponseSchema,
} from '@terafolio/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withUser } from '../src/db/client.js';
import { eq } from 'drizzle-orm';
import { auditEvents, totpResetRequests } from '../src/db/schema.js';
import { onboardFull, totpToken } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

type Account = Awaited<ReturnType<typeof onboardFull>>;

/** Logs the same account in from a fresh cookie jar (another device). */
async function loginOtherDevice(t: TestApp, account: Account, ua: string): Promise<TestApp> {
  t.clock.advance(31_000);
  const device = t.withJar();
  const res = await device.post(
    '/api/auth/login',
    {
      email: account.body.email,
      authKey: account.body.authKey,
      totp: totpToken(account.totpSecret, t.clock.now()),
    },
    { 'user-agent': ua },
  );
  expect(res.status).toBe(200);
  return device;
}

async function listSessions(client: TestApp) {
  const res = await client.get('/api/auth/sessions');
  expect(res.status).toBe(200);
  return SessionsListResponseSchema.parse(await res.json()).sessions;
}

describe('Sesiuni active și jurnal de audit', () => {
  const cleanups: TestApp[] = [];
  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    cleanups.push(t);
    return t;
  }
  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()?.close();
  });

  it('lists only live sessions of the caller and flags the current one', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'sesiuni-a@exemplu.ro');
    await loginOtherDevice(t, a, 'Firefox/135 Laptop');
    const b = t.withJar();
    await onboardFull(b, 'sesiuni-b@exemplu.ro');

    const sessions = await listSessions(t);
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions.map((s) => s.userAgent)).toContain('Firefox/135 Laptop');
    expect((await listSessions(b)).length).toBe(1);
  });

  it('revokes another session, which then gets 401, and audits it', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'revoca@exemplu.ro');
    const other = await loginOtherDevice(t, a, 'Safari iPhone');
    const target = (await listSessions(t)).find((s) => !s.current);
    if (!target) throw Error('missing other session');

    t.clock.advance(1000);
    const res = await t.post(`/api/auth/sessions/${target.id}/revoke`);
    expect(res.status).toBe(204);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect(await listSessions(t)).toHaveLength(1);

    const audit = AuditListResponseSchema.parse(await (await t.get('/api/audit')).json());
    expect(audit.events[0]?.type).toBe('sesiune_revocata');
  });

  it('refuses to revoke the current session', async () => {
    const t = await makeApp();
    await onboardFull(t, 'curenta@exemplu.ro');
    const current = (await listSessions(t))[0];
    if (!current) throw Error('missing session');
    const res = await t.post(`/api/auth/sessions/${current.id}/revoke`);
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'cannot_revoke_current' });
  });

  it('returns 404 for a session id of another account and for malformed ids', async () => {
    const t = await makeApp();
    await onboardFull(t, 'izolare-a@exemplu.ro');
    const b = t.withJar();
    await onboardFull(b, 'izolare-b@exemplu.ro');
    const bSession = (await listSessions(b))[0];
    if (!bSession) throw Error('missing session');

    expect((await t.post(`/api/auth/sessions/${bSession.id}/revoke`)).status).toBe(404);
    expect((await b.get('/api/auth/me')).status).toBe(200);
    expect((await t.post('/api/auth/sessions/nu-e-un-id/revoke')).status).toBe(404);
  });

  it('revoke-others keeps only the current session', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'toate@exemplu.ro');
    const d1 = await loginOtherDevice(t, a, 'Device 1');
    const d2 = await loginOtherDevice(t, a, 'Device 2');

    const res = await t.post('/api/auth/sessions/revoke-others');
    expect(res.status).toBe(200);
    expect(RevokeOthersResponseSchema.parse(await res.json())).toEqual({ revoked: 2 });
    expect((await d1.get('/api/auth/me')).status).toBe(401);
    expect((await d2.get('/api/auth/me')).status).toBe(401);
    expect(await listSessions(t)).toHaveLength(1);
  });

  it('closes the live sync stream of a revoked session (single and revoke-others)', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'sse-revoca@exemplu.ro');
    await loginOtherDevice(t, a, 'Device SSE 1');
    const sessions = await listSessions(t);
    const target = sessions.find((s) => !s.current);
    const current = sessions.find((s) => s.current);
    if (!target || !current) throw Error('missing sessions');
    const hex = (id: string) => Buffer.from(id, 'base64url').toString('hex');
    const single = vi.spyOn(t.events, 'disconnectSession');
    const all = vi.spyOn(t.events, 'disconnectUser');

    expect((await t.post(`/api/auth/sessions/${target.id}/revoke`)).status).toBe(204);
    expect(single).toHaveBeenCalledWith(hex(target.id));

    await loginOtherDevice(t, a, 'Device SSE 2');
    expect((await t.post('/api/auth/sessions/revoke-others')).status).toBe(200);
    expect(all).toHaveBeenCalledTimes(1);
    expect(all.mock.calls[0]?.[1]).toBe(hex(current.id));
  });

  it('audit list returns the latest 50 events newest first and none of another account', async () => {
    const t = await makeApp();
    await onboardFull(t, 'audit-a@exemplu.ro');
    const b = t.withJar();
    await onboardFull(b, 'audit-b@exemplu.ro');
    const me = (await (await t.get('/api/auth/me')).json()) as { userId: string };

    const base = t.clock.now().getTime();
    await withUser(t.db, me.userId, async (tx) => {
      for (let i = 0; i < 60; i++) {
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          userId: me.userId,
          type: i === 59 ? 'parola_schimbata' : 'login',
          createdAt: new Date(base + 60_000 + i * 1000),
          ipTrunc: '192.0.2.0',
          userAgent: 'UA',
        });
      }
    });

    const res = await t.get('/api/audit');
    expect(res.status).toBe(200);
    const { events } = AuditListResponseSchema.parse(await res.json());
    expect(events).toHaveLength(50);
    expect(events[0]?.type).toBe('parola_schimbata');
    const times = events.map((e) => Date.parse(e.createdAt));
    expect([...times].sort((x, y) => y - x)).toEqual(times);

    const bEvents = AuditListResponseSchema.parse(await (await b.get('/api/audit')).json()).events;
    expect(bEvents.every((e) => e.type !== 'parola_schimbata')).toBe(true);
    expect(bEvents.length).toBeLessThan(10);
  });

  it('audit and session routes require a full session and send no-store', async () => {
    const t = await makeApp();
    const anon = t.withJar();
    expect((await anon.get('/api/auth/sessions')).status).toBe(401);
    expect((await anon.get('/api/audit')).status).toBe(401);
    expect((await anon.post('/api/auth/sessions/revoke-others')).status).toBe(401);

    await onboardFull(t, 'nostore@exemplu.ro');
    const res = await t.get('/api/audit');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
  async function auditTypes(client: TestApp): Promise<string[]> {
    const res = await client.get('/api/audit');
    expect(res.status).toBe(200);
    return AuditListResponseSchema.parse(await res.json()).events.map((e) => e.type);
  }

  it('voluntary 2FA reconfiguration cancels an active lost-2FA reset request', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'reconf-reset@exemplu.ro');
    const now = t.clock.now();
    await t.db.insert(totpResetRequests).values({
      id: randomUUID(),
      userId: a.body.userId,
      requestedAt: now,
      effectiveAt: new Date(now.getTime() + 7 * 86_400_000),
    });

    t.clock.advance(31_000);
    const setup = await t.post('/api/auth/2fa/setup', {
      totp: totpToken(a.totpSecret, t.clock.now()),
    });
    expect(setup.status).toBe(200);
    const { secret } = (await setup.json()) as { secret: string };
    t.clock.advance(31_000);
    const confirm = await t.post('/api/auth/2fa/confirm', {
      totp: totpToken(secret, t.clock.now()),
    });
    expect(confirm.status).toBe(200);

    const rows = await t.db
      .select({ cancelledAt: totpResetRequests.cancelledAt })
      .from(totpResetRequests)
      .where(eq(totpResetRequests.userId, a.body.userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.cancelledAt).not.toBeNull();
    expect(await auditTypes(t)).toContain('2fa_pierdut_anulat');
  });

  it('audits deblocare_esuata on a wrong unlock password', async () => {
    const t = await makeApp();
    await onboardFull(t, 'unlock-fail@exemplu.ro');
    const res = await t.post('/api/auth/unlock', {
      authKey: 'A'.repeat(43),
    });
    expect(res.status).toBe(401);
    expect(await auditTypes(t)).toContain('deblocare_esuata');
  });

  it('audits 2fa_verificare_esuata when a full session fails the second factor', async () => {
    const t = await makeApp();
    await onboardFull(t, '2fa-fail@exemplu.ro');
    t.clock.advance(31_000);
    const res = await t.post('/api/auth/2fa/setup', { totp: '000000' });
    expect(res.status).toBe(401);
    const regen = await t.post('/api/auth/2fa/backup-codes/regenerate', { totp: '000000' });
    expect(regen.status).toBe(401);
    const types = await auditTypes(t);
    expect(types.filter((x) => x === '2fa_verificare_esuata')).toHaveLength(2);
  });
});
