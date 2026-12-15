import { randomBytes } from 'node:crypto';
import { ApiErrorSchema, b64u } from '@dc/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, noopSyncEvents } from '../src/app.js';
import { systemClock } from '../src/clock.js';
import { ConfigError, loadConfig } from '../src/config.js';
import { loadMigratorUrl } from '../src/migrate.js';
import { HttpError } from '../src/errors.js';
import { MemoryMailer } from '../src/mail/mailer.js';
import { EXACT_CSP } from '../src/security/headers.js';
import { rateLimit } from '../src/security/rate-limit.js';
import {
  hmac,
  ipTrunc,
  normalizeEmail,
  openServer,
  openServerCompat,
  randomDigits,
  randomToken,
  sealServer,
  totpAad,
  sha256,
  timingSafeEq,
} from '../src/security/server-crypto.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

describe('API skeleton, config, security headers, origin, rate limit & server crypto', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(overrides?: Parameters<typeof createTestApp>[0]): Promise<TestApp> {
    const t = await createTestApp(overrides);
    cleanups.push(t);
    return t;
  }

  afterEach(async () => {
    while (cleanups.length > 0) {
      const t = cleanups.pop();
      if (t) {
        await t.close();
      }
    }
  });

  it('healthz returns ok with exact security headers and no HSTS over http', async () => {
    const t = await makeApp();
    const res = await t.app.request('/api/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(EXACT_CSP).toBe(EXPECTED_CSP);
    expect(res.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  it('sets HSTS only when publicOrigin starts with https://', async () => {
    const t = await makeApp({ publicOrigin: 'https://cabinet.exemplu.ro' });
    const res = await t.app.request('/api/healthz');
    expect(res.status).toBe(200);
    expect(res.headers.get('strict-transport-security')).toBe(
      'max-age=63072000; includeSubDomains',
    );
  });

  it('POST with foreign or missing Origin is 403 with security headers', async () => {
    const t = await makeApp();

    const foreign = await t.post('/api/healthz', {}, { Origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    expect(ApiErrorSchema.parse(await foreign.json())).toEqual({ error: 'forbidden' });
    expect(foreign.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(foreign.headers.get('cache-control')).toBe('no-store');

    const missing = await t.app.request('/api/healthz', { method: 'POST' });
    expect(missing.status).toBe(403);
    expect(await missing.json()).toEqual({ error: 'forbidden' });

    const foreignDelete = await t.delete('/api/healthz', undefined, {
      Origin: 'https://evil.example',
    });
    expect(foreignDelete.status).toBe(403);
    expect(await foreignDelete.json()).toEqual({ error: 'forbidden' });

    const getWithForeignOrigin = await t.get('/api/healthz', {
      Origin: 'https://evil.example',
    });
    expect(getWithForeignOrigin.status).toBe(200);
  });

  it('unknown api route is JSON 404 with security headers and no-store', async () => {
    const t = await makeApp();
    const res = await t.get('/api/nu-exista');
    expect(res.status).toBe(404);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'not_found' });
    expect(res.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('onError handles HttpError, ZodError, and unexpected errors consistently', async () => {
    const t = await makeApp();
    const customApp = createApp({
      config: t.config,
      db: t.db,
      mailer: new MemoryMailer(),
      clock: systemClock,
      events: noopSyncEvents,
    });

    customApp.get('/api/err-http', () => {
      throw new HttpError(429, 'rate_limited', 42);
    });
    customApp.get('/api/err-zod', () => {
      z.object({ email: z.string().email() }).parse({ email: 'invalid' });
      return new Response('ok');
    });
    customApp.get('/api/err-boom', () => {
      throw new Error('secret-sql-param-leak');
    });

    const rHttp = await customApp.request('/api/err-http');
    expect(rHttp.status).toBe(429);
    expect(rHttp.headers.get('retry-after')).toBe('42');
    expect(rHttp.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(rHttp.headers.get('cache-control')).toBe('no-store');
    expect(ApiErrorSchema.parse(await rHttp.json())).toEqual({
      error: 'rate_limited',
      retryAfterSec: 42,
    });

    const rZod = await customApp.request('/api/err-zod');
    expect(rZod.status).toBe(400);
    expect(rZod.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(ApiErrorSchema.parse(await rZod.json())).toEqual({ error: 'invalid_input' });

    const rBoom = await customApp.request('/api/err-boom');
    expect(rBoom.status).toBe(500);
    expect(rBoom.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect(rBoom.headers.get('cache-control')).toBe('no-store');
    const boomBody = await rBoom.text();
    expect(boomBody).not.toContain('secret-sql-param-leak');
    expect(ApiErrorSchema.parse(JSON.parse(boomBody))).toEqual({ error: 'internal' });
  });

  it('loadConfig lists every missing secret and validates fields', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(
      /PUBLIC_ORIGIN.*DATABASE_URL.*APP_ENCRYPTION_KEY.*SERVER_HMAC_SECRET.*SMTP_URL/s,
    );

    const key1 = b64u.encode(randomBytes(32));
    const key2 = b64u.encode(randomBytes(32));

    const cfg = loadConfig({
      PUBLIC_ORIGIN: 'http://localhost:8787',
      DATABASE_URL: 'postgres://dc_app:pw@127.0.0.1:5432/dc',
      APP_ENCRYPTION_KEY: key1,
      SERVER_HMAC_SECRET: key2,
      MAIL_TRANSPORT: 'memory',
    });

    expect(cfg.nodeEnv).toBe('development');
    expect(cfg.port).toBe(8787);
    expect(cfg.publicOrigin).toBe('http://localhost:8787');
    expect(cfg.migratorUrl).toBeUndefined();
    expect(cfg.trustProxy).toBe(false);
    expect(cfg.minKdfMemory).toBe(65536);
    expect(cfg.appEncryptionKey).toHaveLength(32);
    expect(cfg.serverHmacSecret).toHaveLength(32);
    expect(cfg.mail).toEqual({
      transport: 'memory',
      from: 'Dosare clienți <no-reply@dosare-clienti.local>',
    });
    expect(cfg.webDist).toBe('');

    const cfgWithProxy = loadConfig({
      PUBLIC_ORIGIN: 'http://localhost:8787',
      DATABASE_URL: 'postgres://dc_app:pw@127.0.0.1:5432/dc',
      DATABASE_URL_MIGRATOR: 'postgres://postgres:pw@127.0.0.1:5432/dc',
      APP_ENCRYPTION_KEY: key1,
      SERVER_HMAC_SECRET: key2,
      MAIL_TRANSPORT: 'memory',
      TRUST_PROXY: 'true',
    });
    expect(cfgWithProxy.trustProxy).toBe(true);
    expect(cfgWithProxy.migratorUrl).toBe('postgres://postgres:pw@127.0.0.1:5432/dc');

    const cfgWithProxyOne = loadConfig({
      PUBLIC_ORIGIN: 'http://localhost:8787',
      DATABASE_URL: 'postgres://dc_app:pw@127.0.0.1:5432/dc',
      APP_ENCRYPTION_KEY: key1,
      SERVER_HMAC_SECRET: key2,
      MAIL_TRANSPORT: 'memory',
      TRUST_PROXY: '1',
    });
    expect(cfgWithProxyOne.trustProxy).toBe(true);

    expect(() =>
      loadConfig({
        PUBLIC_ORIGIN: 'http://localhost:8787/extra-path',
        DATABASE_URL: 'postgres://dc_app:pw@127.0.0.1:5432/dc',
        DATABASE_URL_MIGRATOR: 'http://not-postgres',
        APP_ENCRYPTION_KEY: b64u.encode(randomBytes(16)),
        SERVER_HMAC_SECRET: 'not*valid*b64u',
        PORT: 'abc',
        MAIL_TRANSPORT: 'file',
      }),
    ).toThrow(
      /PUBLIC_ORIGIN.*DATABASE_URL_MIGRATOR.*APP_ENCRYPTION_KEY.*SERVER_HMAC_SECRET.*PORT.*MAIL_FILE_DIR/s,
    );
  });

  it('loadConfig rejects non-smtp MAIL_TRANSPORT in production and allows missing DATABASE_URL_MIGRATOR', () => {
    const baseProd = {
      NODE_ENV: 'production',
      PUBLIC_ORIGIN: 'https://cabinet.exemplu.ro',
      DATABASE_URL: 'postgres://dc_app:pw@127.0.0.1:5432/dc',
      APP_ENCRYPTION_KEY: b64u.encode(randomBytes(32)),
      SERVER_HMAC_SECRET: b64u.encode(randomBytes(32)),
    };

    expect(() =>
      loadConfig({
        ...baseProd,
        MAIL_TRANSPORT: 'memory',
      }),
    ).toThrow(ConfigError);

    expect(() =>
      loadConfig({
        ...baseProd,
        MAIL_TRANSPORT: 'file',
        MAIL_FILE_DIR: '/tmp/mail',
      }),
    ).toThrow(ConfigError);

    const validProd = loadConfig({
      ...baseProd,
      MAIL_TRANSPORT: 'smtp',
      SMTP_URL: 'smtp://mailpit:1025',
    });
    expect(validProd.migratorUrl).toBeUndefined();
    expect(validProd.trustProxy).toBe(false);
    expect(validProd.mail.transport).toBe('smtp');

    expect(() => loadMigratorUrl({})).toThrow(ConfigError);
    expect(() => loadMigratorUrl({ DATABASE_URL_MIGRATOR: 'http://invalid' })).toThrow(ConfigError);
    expect(
      loadMigratorUrl({ DATABASE_URL_MIGRATOR: 'postgres://postgres:pw@127.0.0.1:5432/dc' }),
    ).toBe('postgres://postgres:pw@127.0.0.1:5432/dc');
  });

  it('rateLimit allows N then blocks with retryAfter and resets after window', async () => {
    const t = await makeApp();
    const key = 'login:203.0.113.0';

    for (let i = 0; i < 5; i++) {
      const r = await rateLimit(t.db, key, 5, 60, t.clock.now());
      expect(r).toEqual({ ok: true, retryAfterSec: 0 });
      t.clock.advance(2_000);
    }

    const blocked = await rateLimit(t.db, key, 5, 60, t.clock.now());
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(50);

    t.clock.advance(50_000);
    const afterWindow = await rateLimit(t.db, key, 5, 60, t.clock.now());
    expect(afterWindow).toEqual({ ok: true, retryAfterSec: 0 });
  });

  it('ipTrunc normalizes IPv4 /24, IPv4-mapped IPv6, IPv6 /48, and invalid inputs', () => {
    expect(ipTrunc('203.0.113.77')).toBe('203.0.113.0');
    expect(ipTrunc('::ffff:203.0.113.77')).toBe('203.0.113.0');
    expect(ipTrunc('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::');
    expect(ipTrunc('2001:0db8:0001:0002::1')).toBe('2001:db8:1::');
    expect(ipTrunc('')).toBe('0.0.0.0');
    expect(ipTrunc('invalid-ip')).toBe('0.0.0.0');
  });

  it('sealServer and openServer roundtrip and reject tampering or wrong key', () => {
    const key = randomBytes(32);
    const otherKey = randomBytes(32);
    const plaintext = new TextEncoder().encode('totp-secret-bytes-123');

    const sealed = sealServer(key, plaintext);
    expect(sealed.length).toBe(12 + plaintext.length + 16);
    expect(Buffer.compare(openServer(key, sealed), Buffer.from(plaintext))).toBe(0);

    const tamperedCt = Buffer.from(sealed);
    tamperedCt[14] = (tamperedCt[14] ?? 0) ^ 0xff;
    expect(() => openServer(key, tamperedCt)).toThrow();

    const tamperedTag = Buffer.from(sealed);
    tamperedTag[tamperedTag.length - 1] = (tamperedTag[tamperedTag.length - 1] ?? 0) ^ 0x01;
    expect(() => openServer(key, tamperedTag)).toThrow();

    expect(() => openServer(otherKey, sealed)).toThrow();
    expect(() => openServer(key, Buffer.alloc(10))).toThrow();
  });

  it('sealServer binds AAD; openServerCompat falls back to legacy no-AAD ciphertext', () => {
    const key = randomBytes(32);
    const plaintext = new TextEncoder().encode('JBSWY3DPEHPK3PXP');
    const aadA = totpAad('user-a');
    const sealed = sealServer(key, plaintext, aadA);
    expect(openServer(key, sealed, aadA).toString('utf8')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => openServer(key, sealed, totpAad('user-b'))).toThrow();
    expect(() => openServer(key, sealed)).toThrow();

    const modern = openServerCompat(key, sealed, aadA);
    expect(modern.legacy).toBe(false);
    expect(modern.plaintext.toString('utf8')).toBe('JBSWY3DPEHPK3PXP');

    const legacySealed = sealServer(key, plaintext);
    const legacy = openServerCompat(key, legacySealed, aadA);
    expect(legacy.legacy).toBe(true);
    expect(legacy.plaintext.toString('utf8')).toBe('JBSWY3DPEHPK3PXP');

    expect(() => openServerCompat(key, sealed, totpAad('user-b'))).toThrow();
  });

  it('timingSafeEq, normalizeEmail, randomDigits, randomToken, sha256, hmac work correctly', () => {
    expect(timingSafeEq(Buffer.from('abc'), Buffer.from('abc'))).toBe(true);
    expect(timingSafeEq(Buffer.from('abc'), Buffer.from('abd'))).toBe(false);
    expect(timingSafeEq(Buffer.from('abc'), Buffer.from('abcd'))).toBe(false);

    expect(normalizeEmail('  TeRaPeUt@Exemplu.RO  ')).toBe('terapeut@exemplu.ro');
    expect(normalizeEmail('e\u0301@exemplu.ro')).toBe('\u00e9@exemplu.ro');

    const code = randomDigits(8);
    expect(code).toMatch(/^\d{8}$/);

    const tok = randomToken(32);
    expect(b64u.decode(tok)).toHaveLength(32);

    expect(sha256('abc')).toHaveLength(32);
    const k = randomBytes(32);
    expect(hmac(k, 'abc')).toHaveLength(32);
    expect(Buffer.compare(hmac(k, 'abc'), hmac(k, 'abc'))).toBe(0);
    expect(Buffer.compare(hmac(k, 'abc'), hmac(k, 'abd'))).not.toBe(0);
  });

  it('TestApp cookie jar handles multi-cookie Set-Cookie, Max-Age=0 deletion, and withJar isolation', async () => {
    const t = await makeApp();

    t.app.post('/api/__test-cookies', (c) => {
      c.header('Set-Cookie', 'a=1; HttpOnly; Path=/', { append: true });
      c.header('Set-Cookie', 'b=2; HttpOnly; Path=/', { append: true });
      return c.json({ ok: true });
    });
    t.app.post('/api/__test-clear-a', (c) => {
      c.header('Set-Cookie', 'a=; Max-Age=0; Path=/');
      return c.json({ ok: true });
    });
    t.app.get('/api/__test-echo-cookies', (c) => {
      return c.json({ cookie: c.req.header('cookie') ?? '' });
    });

    const other = t.withJar();

    await t.post('/api/__test-cookies');
    const echo1 = (await (await t.get('/api/__test-echo-cookies')).json()) as { cookie: string };
    expect(echo1.cookie).toContain('a=1');
    expect(echo1.cookie).toContain('b=2');

    const echoOther = (await (await other.get('/api/__test-echo-cookies')).json()) as {
      cookie: string;
    };
    expect(echoOther.cookie).toBe('');

    await t.post('/api/__test-clear-a');
    const echo2 = (await (await t.get('/api/__test-echo-cookies')).json()) as { cookie: string };
    expect(echo2.cookie).not.toContain('a=');
    expect(echo2.cookie).toContain('b=2');
  });
});
