import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, noopSyncEvents } from '../src/app.js';
import { systemClock } from '../src/clock.js';
import { log, redact } from '../src/log.js';
import { MemoryMailer } from '../src/mail/mailer.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

describe('Structured logging & secret redaction', () => {
  const cleanups: TestApp[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const t = cleanups.pop();
      if (t) {
        await t.close();
      }
    }
  });

  it('redact removes secrets at any depth', () => {
    expect(
      redact({
        a: 1,
        authKey: 'x',
        nested: {
          recoveryCode: 'y',
          ok: 2,
          deeper: {
            sessionToken: 'tok',
            passwordHash: 'pw',
            serverSecret: 'sec',
            cookieHeader: 'c',
            dekProof: 'dp',
            wrappedDek: 'wd',
            envelope: { iv: '1', ct: '2' },
            totpSeed: 'seed',
            safe: 'visible',
          },
        },
      }),
    ).toEqual({
      a: 1,
      nested: {
        ok: 2,
        deeper: {
          safe: 'visible',
        },
      },
    });
  });

  it('redact handles arrays, Date, Error without leaking message, Buffer, and circular refs', () => {
    const dt = new Date('2026-05-10T10:00:00.000Z');
    const cause = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
    });
    const dbErr = new Error('Failed query: insert into users params: secret-param', { cause });
    dbErr.name = 'DrizzleQueryError';

    const circular: Record<string, unknown> = { ok: true, secret: 'nope' };
    circular.self = circular;

    const result = redact({
      items: [{ token: 'bad', id: 1 }, dt],
      err: dbErr,
      rawBytes: Buffer.from('super-secret-bytes'),
      circular,
    }) as Record<string, unknown>;

    expect(result.items).toEqual([{ id: 1 }, '2026-05-10T10:00:00.000Z']);
    expect(result.err).toEqual({ name: 'DrizzleQueryError', sqlState: '23505' });
    expect(JSON.stringify(result)).not.toContain('secret-param');
    expect(JSON.stringify(result)).not.toContain('super-secret-bytes');
    expect(result.circular).toEqual({ ok: true, self: '[Circular]' });
  });

  it('log writes a single redacted JSON line to stdout', () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    log('test_event', { userId: 'u1', authKey: 'never', nested: { totpSecret: 'nope', ok: 1 } });

    expect(lines).toHaveLength(1);
    const firstLine = lines[0] ?? '';
    expect(firstLine).toMatch(/\n$/);
    const parsed = JSON.parse(firstLine) as Record<string, unknown>;
    expect(typeof parsed.ts).toBe('string');
    expect(parsed.event).toBe('test_event');
    expect(parsed.userId).toBe('u1');
    expect(parsed.authKey).toBeUndefined();
    expect(parsed.nested).toEqual({ ok: 1 });
  });

  it('access middleware logs method, path, status, duration without query/body and onError omits raw DB messages', async () => {
    const t = await createTestApp();
    cleanups.push(t);

    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    const app = createApp({
      config: t.config,
      db: t.db,
      mailer: new MemoryMailer(),
      clock: systemClock,
      events: noopSyncEvents,
    });

    app.post('/api/test-db-fail', () => {
      const pgCause = Object.assign(new Error('permission denied for relation records'), {
        code: '42501',
      });
      const err = new Error('Failed query: SELECT * FROM users WHERE auth_hash = $1 params: ["super-secret"]', {
        cause: pgCause,
      });
      err.name = 'DrizzleQueryError';
      throw err;
    });

    const res1 = await app.request('/api/healthz?token=super-secret-query');
    expect(res1.status).toBe(200);

    const res2 = await app.request('/api/test-db-fail?code=12345678', {
      method: 'POST',
      headers: {
        Origin: t.config.publicOrigin,
        Cookie: 'sid=secret-cookie',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ authKey: 'body-secret' }),
    });
    expect(res2.status).toBe(500);

    const allLogs = lines.join('');
    expect(allLogs).not.toContain('super-secret-query');
    expect(allLogs).not.toContain('12345678');
    expect(allLogs).not.toContain('secret-cookie');
    expect(allLogs).not.toContain('body-secret');
    expect(allLogs).not.toContain('super-secret');
    expect(allLogs).not.toContain('SELECT * FROM users');

    const entries = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    const healthLog = entries.find((e) => e.event === 'http_request' && e.path === '/api/healthz');
    expect(healthLog).toMatchObject({ method: 'GET', path: '/api/healthz', status: 200 });
    expect(typeof healthLog?.durationMs).toBe('number');

    const errLog = entries.find((e) => e.event === 'http_error');
    expect(errLog).toMatchObject({
      method: 'POST',
      path: '/api/test-db-fail',
      errorName: 'DrizzleQueryError',
      sqlState: '42501',
    });
  });
});
