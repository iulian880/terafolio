import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import type pg from 'pg';
import { createApp } from '../../src/app.js';
import { type AppEnv, requireSession } from '../../src/auth/session.js';
import type { Clock } from '../../src/clock.js';
import type { Config } from '../../src/config.js';
import { createDb, type Db } from '../../src/db/client.js';
import { MemoryMailer } from '../../src/mail/mailer.js';
import type { Latency } from '../../src/security/latency.js';
import { SyncEvents } from '../../src/sync/events.js';
import { requireEnv, truncateAll } from './db.js';

export type TestClock = Clock & {
  advance(ms: number): void;
};

/**
 * Fake monotonic clock for latency floors: `sleep(ms)` advances virtual time
 * instantly, so tests assert the floor without waiting for it.
 */
export type FakeLatency = Latency & { sleeps: number[] };

export type RequestHeaders = Record<string, string | undefined>;

export type TestApp = {
  app: Hono<AppEnv>;
  config: Config;
  db: Db;
  pool: pg.Pool;
  mailer: MemoryMailer;
  clock: TestClock;
  events: SyncEvents;
  latency: FakeLatency;
  post(path: string, body?: unknown, headers?: RequestHeaders): Promise<Response>;
  put(path: string, body?: unknown, headers?: RequestHeaders): Promise<Response>;
  get(path: string, headers?: RequestHeaders): Promise<Response>;
  delete(path: string, body?: unknown, headers?: RequestHeaders): Promise<Response>;
  withJar(): TestApp;
  close(): Promise<void>;
};

export type TestAppOverrides = Partial<
  Pick<
    Config,
    'publicOrigin' | 'minKdfMemory' | 'trustProxy' | 'analyticsOwner' | 'analyticsRequire2fa'
  >
> & {
  blobQuotaBytes?: number;
};

function applySetCookies(jar: Map<string, string>, setCookies: string[], now: Date): void {
  for (const header of setCookies) {
    const parts = header.split(';').map((part) => part.trim());
    const first = parts[0];
    if (!first) {
      continue;
    }
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const name = first.slice(0, eqIdx).trim();
    const value = first.slice(eqIdx + 1).trim();

    let expired = false;
    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i] ?? '';
      const attrEq = attr.indexOf('=');
      if (attrEq <= 0) {
        continue;
      }
      const attrName = attr.slice(0, attrEq).trim().toLowerCase();
      const attrVal = attr.slice(attrEq + 1).trim();

      if (attrName === 'max-age') {
        const maxAge = Number(attrVal);
        if (!Number.isNaN(maxAge) && maxAge <= 0) {
          expired = true;
        }
      } else if (attrName === 'expires') {
        const expMs = Date.parse(attrVal);
        if (!Number.isNaN(expMs) && expMs <= now.getTime()) {
          expired = true;
        }
      }
    }

    if (expired) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function buildHeaders(
  jar: Map<string, string>,
  publicOrigin: string,
  extra?: RequestHeaders,
  hasJsonBody = false,
): Headers {
  const headers = new Headers();
  let originProvided = false;
  let cookieProvided = false;
  let contentTypeProvided = false;

  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      const lower = key.toLowerCase();
      if (lower === 'origin') {
        originProvided = true;
      } else if (lower === 'cookie') {
        cookieProvided = true;
      } else if (lower === 'content-type') {
        contentTypeProvided = true;
      }
      if (value !== undefined) {
        headers.set(key, value);
      }
    }
  }

  if (!originProvided) {
    headers.set('Origin', publicOrigin);
  }

  if (!cookieProvided && jar.size > 0) {
    const serialized = Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headers.set('Cookie', serialized);
  }

  if (hasJsonBody && !contentTypeProvided) {
    headers.set('Content-Type', 'application/json');
  }

  return headers;
}

export async function createTestApp(overrides: TestAppOverrides = {}): Promise<TestApp> {
  const adminUrl = requireEnv('TEST_ADMIN_URL');
  const databaseUrl = requireEnv('TEST_DATABASE_URL');

  await truncateAll(adminUrl);

  const { db, pool } = createDb(databaseUrl);
  const mailer = new MemoryMailer();

  let nowMs = Date.now();
  const clock: TestClock = {
    now: () => new Date(nowMs),
    advance: (ms: number) => {
      nowMs += ms;
    },
  };

  const config: Config = {
    nodeEnv: 'test',
    analyticsOwner: overrides.analyticsOwner,
    analyticsRequire2fa: overrides.analyticsRequire2fa,
    port: 8787,
    publicOrigin: overrides.publicOrigin ?? 'http://localhost:8787',
    trustProxy: overrides.trustProxy ?? true,
    databaseUrl,
    migratorUrl: adminUrl,
    appEncryptionKey: randomBytes(32),
    serverHmacSecret: randomBytes(32),
    minKdfMemory: overrides.minKdfMemory ?? 65536,
    mail: {
      transport: 'memory',
      from: 'Dosare clienți <no-reply@dosare-clienti.local>',
    },
    webDist: '',
  };

  const events = new SyncEvents();
  let virtualMs = 0;
  const latency: FakeLatency = {
    sleeps: [],
    now: () => virtualMs,
    sleep: async (ms: number) => {
      latency.sleeps.push(ms);
      virtualMs += ms;
    },
  };
  const deps = {
    config,
    db,
    mailer,
    clock,
    events,
    latency,
    ...(overrides.blobQuotaBytes !== undefined ? { blobQuotaBytes: overrides.blobQuotaBytes } : {}),
  };
  const app = createApp(deps);
  app.get('/api/__test/full', requireSession(deps, 'full'), (c) => c.json({ ok: true }));

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) {
      return;
    }
    closed = true;
    await pool.end();
  };

  const wrapWithJar = (jar: Map<string, string>): TestApp => {
    const sendRequest = async (
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      path: string,
      body?: unknown,
      extraHeaders?: RequestHeaders,
    ): Promise<Response> => {
      let serializedBody: BodyInit | undefined;
      let isJson = false;

      if (body !== undefined) {
        if (
          typeof body === 'string' ||
          body instanceof Uint8Array ||
          body instanceof ArrayBuffer ||
          body instanceof FormData
        ) {
          serializedBody = body as BodyInit;
        } else {
          serializedBody = JSON.stringify(body);
          isJson = true;
        }
      }

      const headers = buildHeaders(jar, config.publicOrigin, extraHeaders, isJson);
      const init: RequestInit = { method, headers };
      if (serializedBody !== undefined) {
        init.body = serializedBody;
      }

      const res = await app.request(path, init);
      const setCookies = res.headers.getSetCookie();
      if (setCookies.length > 0) {
        applySetCookies(jar, setCookies, clock.now());
      }
      return res;
    };

    return {
      app,
      config,
      db,
      pool,
      mailer,
      clock,
      events,
      latency,
      post: (path, body, headers) => sendRequest('POST', path, body, headers),
      put: (path, body, headers) => sendRequest('PUT', path, body, headers),
      get: (path, headers) => sendRequest('GET', path, undefined, headers),
      delete: (path, body, headers) => sendRequest('DELETE', path, body, headers),
      withJar: () => wrapWithJar(new Map<string, string>()),
      close,
    };
  };

  return wrapWithJar(new Map<string, string>());
}
