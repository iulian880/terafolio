import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AppDeps, noopSyncEvents } from '../src/app.js';
import { audit } from '../src/audit.js';
import { withUser } from '../src/db/client.js';
import { auditEvents, emailCodes, rateLimits, sessions, users } from '../src/db/schema.js';
import { runMaintenance, startJobs } from '../src/jobs.js';
import {
  fakeAccount,
  lastCode,
  onboardFull,
  registerAndVerify,
} from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function makeDeps(t: TestApp): AppDeps {
  return {
    config: t.config,
    db: t.db,
    mailer: t.mailer,
    clock: t.clock,
    events: noopSyncEvents,
  };
}

describe('Joburi de întreținere (jobs.ts)', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    cleanups.push(t);
    return t;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const t = cleanups.pop();
      if (t) {
        await t.close();
      }
    }
  });

  it('reminders sent exactly once at day 3 and day 6', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const { body } = await onboardFull(t, 'reminders@example.com');

    const pub = t.withJar();
    expect((await pub.post('/api/auth/2fa/lost/request', { email: body.email })).status).toBe(204);
    const code = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await pub.post('/api/auth/2fa/lost/confirm', { email: body.email, code })).status,
    ).toBe(200);

    // Ziua 1 -> niciun memento
    t.clock.advance(1 * DAY_MS);
    expect((await runMaintenance(deps)).remindersSent).toBe(0);

    // Ziua 3 (prima rulare) -> 1 memento (4 zile rămase)
    t.clock.advance(2 * DAY_MS);
    expect((await runMaintenance(deps)).remindersSent).toBe(1);

    // Ziua 3 (a doua rulare) -> 0 mementouri
    expect((await runMaintenance(deps)).remindersSent).toBe(0);

    // Ziua 6 (prima rulare) -> 1 memento (1 zi rămasă)
    t.clock.advance(3 * DAY_MS);
    expect((await runMaintenance(deps)).remindersSent).toBe(1);

    // Ziua 6 (a doua rulare) -> 0 mementouri
    expect((await runMaintenance(deps)).remindersSent).toBe(0);

    const reminders = t.mailer.sent.filter((m) => m.tag === 'totp_lost_reminder');
    expect(reminders).toHaveLength(2);
    expect(reminders[0]?.text).toContain('4 zile');
    expect(reminders[1]?.text).toContain('1 zi');

    // Edge case: dacă întreținerea nu a rulat în ziua 3 și rulează de 2 ori în ziua 6,
    // trimite doar mementoul de „1 zi” o singură dată (nu trimite retroactiv „4 zile”).
    const secondClient = t.withJar();
    const { body: body2 } = await onboardFull(secondClient, 'reminders-skip-d3@example.com');
    const pub2 = t.withJar();
    expect((await pub2.post('/api/auth/2fa/lost/request', { email: body2.email })).status).toBe(
      204,
    );
    const code2 = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await pub2.post('/api/auth/2fa/lost/confirm', { email: body2.email, code: code2 })).status,
    ).toBe(200);

    t.clock.advance(6 * DAY_MS);
    const r1 = await runMaintenance(deps);
    expect(r1.remindersSent).toBe(1);
    t.clock.advance(HOUR_MS);
    const r2 = await runMaintenance(deps);
    expect(r2.remindersSent).toBe(0);

    const remindersUser2 = t.mailer.sent.filter(
      (m) => m.tag === 'totp_lost_reminder' && m.to === body2.email,
    );
    expect(remindersUser2).toHaveLength(1);
    expect(remindersUser2[0]?.text).toContain('1 zi');
  });

  it('unverified accounts older than 7 days are deleted; verified kept', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);

    // Cont A: neverificat, vechi de 8 zile (+ eveniment audit pt. a verifica cascade sub terafolio_app)
    const oldUnverified = fakeAccount('old-unverified@example.com');
    expect((await t.withJar().post('/api/auth/register', oldUnverified)).status).toBe(201);
    await audit(t.db, oldUnverified.userId, 'login_esuat', { ip: '1.2.3.4', ua: 'test' }, t.clock.now());
    // Setăm explicit createdAt = clock.now() pentru a decupla de ceasul real al Postgres
    await t.db
      .update(users)
      .set({ createdAt: t.clock.now() })
      .where(eq(users.id, oldUnverified.userId));

    // Cont B: verificat, vechi de 8 zile -> trebuie păstrat
    const { body: oldVerified } = await registerAndVerify(t.withJar(), 'old-verified@example.com');
    await t.db
      .update(users)
      .set({ createdAt: t.clock.now() })
      .where(eq(users.id, oldVerified.userId));

    // Avansăm 5 zile și creăm Cont C: neverificat, vechi de 3 zile -> trebuie păstrat
    t.clock.advance(5 * DAY_MS);
    const freshUnverified = fakeAccount('fresh-unverified@example.com');
    expect((await t.withJar().post('/api/auth/register', freshUnverified)).status).toBe(201);
    await t.db
      .update(users)
      .set({ createdAt: t.clock.now() })
      .where(eq(users.id, freshUnverified.userId));

    // Avansăm 3 zile (total 8 zile pentru A și B, 3 zile pentru C)
    t.clock.advance(3 * DAY_MS);

    const report = await runMaintenance(deps);
    expect(report.deletedUnverifiedUsers).toBe(1);

    const remaining = await t.db.select({ id: users.id }).from(users);
    const remainingIds = new Set(remaining.map((r) => r.id));
    expect(remainingIds.has(oldUnverified.userId)).toBe(false);
    expect(remainingIds.has(oldVerified.userId)).toBe(true);
    expect(remainingIds.has(freshUnverified.userId)).toBe(true);

    // Idempotență
    expect((await runMaintenance(deps)).deletedUnverifiedUsers).toBe(0);
  });

  it('audit older than 90 days deleted', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);

    const { body: user1 } = await onboardFull(t.withJar(), 'audit-u1@example.com');
    const { body: user2 } = await onboardFull(t.withJar(), 'audit-u2@example.com');

    const t0 = t.clock.now();
    await audit(t.db, user1.userId, 'login', { ip: '10.0.0.1', ua: 'old-u1' }, t0);
    await audit(t.db, user2.userId, 'login', { ip: '10.0.0.2', ua: 'old-u2' }, t0);

    const u1OldCount = (
      await withUser(t.db, user1.userId, (tx) => tx.select().from(auditEvents))
    ).length;
    const u2OldCount = (
      await withUser(t.db, user2.userId, (tx) => tx.select().from(auditEvents))
    ).length;
    expect(u1OldCount).toBeGreaterThanOrEqual(2);
    expect(u2OldCount).toBeGreaterThanOrEqual(2);

    // Avansăm 80 zile și inserăm evenimente noi care trebuie păstrate
    t.clock.advance(80 * DAY_MS);
    const t80 = t.clock.now();
    await audit(t.db, user1.userId, 'sesiune_revocata', { ip: '10.0.0.1', ua: 'fresh-u1' }, t80);
    await audit(t.db, user2.userId, 'sesiune_revocata', { ip: '10.0.0.2', ua: 'fresh-u2' }, t80);

    // Avansăm încă 11 zile (total 91 zile de la t0, 11 zile de la t80)
    t.clock.advance(11 * DAY_MS);

    // Rulăm întreținerea prin conexiunea terafolio_app (cu FORCE ROW LEVEL SECURITY pe audit_events)
    const report = await runMaintenance(deps);
    expect(report.deletedOldAuditEvents).toBe(u1OldCount + u2OldCount);

    // Verificăm efectiv în DB prin withUser că au rămas DOAR evenimentele recente
    const u1Remaining = await withUser(t.db, user1.userId, (tx) => tx.select().from(auditEvents));
    const u2Remaining = await withUser(t.db, user2.userId, (tx) => tx.select().from(auditEvents));
    expect(u1Remaining).toHaveLength(1);
    expect(u1Remaining[0]?.userAgent).toBe('fresh-u1');
    expect(u2Remaining).toHaveLength(1);
    expect(u2Remaining[0]?.userAgent).toBe('fresh-u2');

    // A doua rulare nu mai șterge nimic
    expect((await runMaintenance(deps)).deletedOldAuditEvents).toBe(0);
  });

  it('cleans up expired email_codes (>1d) and expired/revoked sessions while keeping active ones', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const { body } = await onboardFull(t, 'cleanup-misc@example.com');
    const now = t.clock.now();

    // Curățăm codurile create în timpul onboardFull ca să avem numărătoare exactă
    await t.db.delete(emailCodes);
    await t.db.delete(sessions);

    // Coduri email: 1 expirat > 1 zi (se șterge), 1 expirat acum 2h (se păstrează), 1 activ (se păstrează)
    const oldExpiredCodeId = randomUUID();
    const recentExpiredCodeId = randomUUID();
    const activeCodeId = randomUUID();
    await t.db.insert(emailCodes).values([
      {
        id: oldExpiredCodeId,
        userId: body.userId,
        purpose: 'verify',
        codeHash: randomBytes(32),
        attempts: 0,
        expiresAt: new Date(now.getTime() - DAY_MS - 1000),
      },
      {
        id: recentExpiredCodeId,
        userId: body.userId,
        purpose: 'verify',
        codeHash: randomBytes(32),
        attempts: 0,
        expiresAt: new Date(now.getTime() - 2 * HOUR_MS),
      },
      {
        id: activeCodeId,
        userId: body.userId,
        purpose: 'verify',
        codeHash: randomBytes(32),
        attempts: 0,
        expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
      },
    ]);

    // Sesiuni:
    // - 1 cu idle_expires_at < now (se șterge)
    // - 1 cu absolute_expires_at < now (se șterge)
    // - 1 cu revoked_at < now - 1 zi (se șterge)
    // - 1 cu revoked_at acum 1h (se păstrează)
    // - 1 activă (se păstrează)
    const idleExpiredId = randomBytes(32);
    const absExpiredId = randomBytes(32);
    const oldRevokedId = randomBytes(32);
    const recentRevokedId = randomBytes(32);
    const activeSessionId = randomBytes(32);

    await t.db.insert(sessions).values([
      {
        id: idleExpiredId,
        userId: body.userId,
        stage: 'full',
        createdAt: new Date(now.getTime() - 40 * DAY_MS),
        lastSeenAt: new Date(now.getTime() - 31 * DAY_MS),
        idleExpiresAt: new Date(now.getTime() - 1000),
        absoluteExpiresAt: new Date(now.getTime() + 50 * DAY_MS),
        ipTrunc: '1.2.3.0',
        userAgent: 'idle-exp',
      },
      {
        id: absExpiredId,
        userId: body.userId,
        stage: 'full',
        createdAt: new Date(now.getTime() - 91 * DAY_MS),
        lastSeenAt: new Date(now.getTime() - HOUR_MS),
        idleExpiresAt: new Date(now.getTime() + 10 * DAY_MS),
        absoluteExpiresAt: new Date(now.getTime() - 1000),
        ipTrunc: '1.2.3.0',
        userAgent: 'abs-exp',
      },
      {
        id: oldRevokedId,
        userId: body.userId,
        stage: 'full',
        createdAt: new Date(now.getTime() - 5 * DAY_MS),
        lastSeenAt: new Date(now.getTime() - 2 * DAY_MS),
        idleExpiresAt: new Date(now.getTime() + 20 * DAY_MS),
        absoluteExpiresAt: new Date(now.getTime() + 80 * DAY_MS),
        ipTrunc: '1.2.3.0',
        userAgent: 'old-revoked',
        revokedAt: new Date(now.getTime() - DAY_MS - 1000),
      },
      {
        id: recentRevokedId,
        userId: body.userId,
        stage: 'full',
        createdAt: new Date(now.getTime() - 2 * HOUR_MS),
        lastSeenAt: new Date(now.getTime() - HOUR_MS),
        idleExpiresAt: new Date(now.getTime() + 20 * DAY_MS),
        absoluteExpiresAt: new Date(now.getTime() + 80 * DAY_MS),
        ipTrunc: '1.2.3.0',
        userAgent: 'recent-revoked',
        revokedAt: new Date(now.getTime() - HOUR_MS),
      },
      {
        id: activeSessionId,
        userId: body.userId,
        stage: 'full',
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + 30 * DAY_MS),
        absoluteExpiresAt: new Date(now.getTime() + 90 * DAY_MS),
        ipTrunc: '1.2.3.0',
        userAgent: 'active',
      },
    ]);

    const report = await runMaintenance(deps);
    expect(report.deletedExpiredCodes).toBe(1);
    expect(report.deletedExpiredSessions).toBe(3);

    const remainingCodes = await t.db.select({ id: emailCodes.id }).from(emailCodes);
    expect(new Set(remainingCodes.map((c) => c.id))).toEqual(
      new Set([recentExpiredCodeId, activeCodeId]),
    );

    const remainingSessions = await t.db.select({ ua: sessions.userAgent }).from(sessions);
    expect(new Set(remainingSessions.map((s) => s.ua))).toEqual(
      new Set(['recent-revoked', 'active']),
    );
  });

  it('startJobs schedules maintenance and catches errors without crashing', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);

    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const failingDb = {
      ...deps.db,
      delete: () => {
        throw new Error('simulated_db_failure');
      },
    } as unknown as AppDeps['db'];

    const stop = startJobs({ ...deps, db: failingDb }, 25);
    try {
      await new Promise((resolve) => setTimeout(resolve, 90));
    } finally {
      stop();
    }

    const calls = stdoutSpy.mock.calls.map((c) => String(c[0]));
    expect(calls.some((line) => line.includes('"event":"maintenance_error"'))).toBe(true);
    // Nu scurge mesajul brut al erorii în log, doar numele erorii redactat
    expect(calls.some((line) => line.includes('simulated_db_failure'))).toBe(false);
  });

  it('isolates SMTP errors in runMaintenance: records audit and still processes subsequent users', async () => {
    const t = await makeApp();
    const { body: user1 } = await onboardFull(t.withJar(), 'smtp-fail-u1@example.com');
    const { body: user2 } = await onboardFull(t.withJar(), 'smtp-ok-u2@example.com');

    for (const u of [user1, user2]) {
      const pub = t.withJar();
      expect((await pub.post('/api/auth/2fa/lost/request', { email: u.email })).status).toBe(204);
      const code = lastCode(t.mailer, 'totp_lost_code');
      expect((await pub.post('/api/auth/2fa/lost/confirm', { email: u.email, code })).status).toBe(
        200,
      );
    }

    t.clock.advance(7 * DAY_MS);

    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const flakyMailer = {
      send: async (m: Parameters<AppDeps['mailer']['send']>[0]) => {
        if (m.to === user1.email) {
          throw new Error('smtp_transient_secret_banner');
        }
        await t.mailer.send(m);
      },
    };

    const report = await runMaintenance({ ...makeDeps(t), mailer: flakyMailer });
    expect(report.totpResetsCompleted).toBe(2);

    // Utilizatorul 1: auditul '2fa_resetat' a fost înregistrat chiar dacă emailul a eșuat
    const u1Events = await withUser(t.db, user1.userId, (tx) => tx.select().from(auditEvents));
    expect(u1Events.some((e) => e.type === '2fa_resetat')).toBe(true);
    const [u1Row] = await t.db
      .select({ totpEnabledAt: users.totpEnabledAt })
      .from(users)
      .where(eq(users.id, user1.userId));
    expect(u1Row?.totpEnabledAt).toBeNull();

    // Utilizatorul 2: resetarea s-a finalizat, auditul există și emailul a fost trimis în aceeași rulare
    const u2Events = await withUser(t.db, user2.userId, (tx) => tx.select().from(auditEvents));
    expect(u2Events.some((e) => e.type === '2fa_resetat')).toBe(true);
    const [u2Row] = await t.db
      .select({ totpEnabledAt: users.totpEnabledAt })
      .from(users)
      .where(eq(users.id, user2.userId));
    expect(u2Row?.totpEnabledAt).toBeNull();
    expect(
      t.mailer.sent.filter((m) => m.tag === 'totp_reset_done' && m.to === user2.email),
    ).toHaveLength(1);

    // Eroarea SMTP a fost logată redactat (fără mesaj brut și fără adresa de email)
    const logLines = stdoutSpy.mock.calls.map((c) => String(c[0]));
    expect(logLines.some((line) => line.includes('"event":"maintenance_mail_error"'))).toBe(true);
    expect(logLines.some((line) => line.includes('smtp_transient_secret_banner'))).toBe(false);
    expect(logLines.some((line) => line.includes(user1.email))).toBe(false);
  });

  it('deletes expired rate_limits rows older than 24h while keeping recent rows', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const now = t.clock.now();

    await t.db.delete(rateLimits);
    await t.db.insert(rateLimits).values([
      {
        key: 'old-rl:1.2.3.0',
        windowStart: new Date(now.getTime() - DAY_MS - 1000),
        count: 5,
      },
      {
        key: 'fresh-rl:1.2.3.0',
        windowStart: new Date(now.getTime() - 2 * HOUR_MS),
        count: 2,
      },
    ]);

    const report = await runMaintenance(deps);
    expect(report.deletedExpiredRateLimits).toBe(1);

    const remaining = await t.db.select({ key: rateLimits.key }).from(rateLimits);
    expect(remaining).toEqual([{ key: 'fresh-rl:1.2.3.0' }]);

    expect((await runMaintenance(deps)).deletedExpiredRateLimits).toBe(0);
  });

  it('disconnects active SSE streams when 7-day 2FA reset completes', async () => {
    const t = await makeApp();
    const deps: AppDeps = {
      config: t.config,
      db: t.db,
      mailer: t.mailer,
      clock: t.clock,
      events: t.events,
    };
    const { body } = await onboardFull(t, 'sse-reset-2fa@example.com');

    const sseRes = await t.get('/api/sync/events');
    expect(sseRes.status).toBe(200);
    if (!sseRes.body) {
      throw new Error('Răspunsul SSE nu are body');
    }
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain('event: hello');

    const pub = t.withJar();
    expect((await pub.post('/api/auth/2fa/lost/request', { email: body.email })).status).toBe(204);
    const code = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await pub.post('/api/auth/2fa/lost/confirm', { email: body.email, code })).status,
    ).toBe(200);

    t.clock.advance(7 * DAY_MS);
    const report = await runMaintenance(deps);
    expect(report.totpResetsCompleted).toBe(1);

    const nextChunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Streamul SSE nu s-a închis după resetarea 2FA')), 2000),
      ),
    ]);
    expect(nextChunk.done).toBe(true);
    expect(t.events.listenerCount(body.userId)).toBe(0);
  });
});
