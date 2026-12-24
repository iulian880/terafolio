import { randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  CounterEnsureResponse,
  CounterNextResponse,
  CounterReleaseResponse,
} from '@terafolio/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createDb, withUser } from '../src/db/client.js';
import { counters, rateLimits } from '../src/db/schema.js';
import { MAX_AUTH_BODY_BYTES } from '../src/security/body-limit.js';
import { insertUser, requireEnv, truncateAll } from './helpers/db.js';
import { onboardFull, registerAndVerify } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

async function expectPgError(
  promise: Promise<unknown>,
  expected: { code: string; message: RegExp },
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(Error);
  const root =
    caught instanceof Error && caught.cause instanceof Error
      ? (caught.cause as Error & { code?: string })
      : (caught as Error & { code?: string });
  expect(root.code).toBe(expected.code);
  expect(root.message).toMatch(expected.message);
}

describe('Counters API & Postgres RLS', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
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

  it('next pentru protocol și client incrementează independent (1, 2, 3) per utilizator', async () => {
    const tA = await makeApp();
    const tB = tA.withJar();

    await onboardFull(tA, 'counters-a@exemplu.ro');
    await onboardFull(tB, 'counters-b@exemplu.ro');

    const aProtocol: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await tA.post('/api/counters/protocol/next');
      expect(res.status).toBe(200);
      aProtocol.push(CounterNextResponse.parse(await res.json()).value);
    }
    expect(aProtocol).toEqual([1, 2, 3]);

    const aClient: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await tA.post('/api/counters/client/next');
      expect(res.status).toBe(200);
      aClient.push(CounterNextResponse.parse(await res.json()).value);
    }
    expect(aClient).toEqual([1, 2, 3]);

    // Chitanțele au numerotarea lor, separată de protocoale și dosare
    for (const value of [1, 2]) {
      const res = await tA.post('/api/counters/receipt/next');
      expect(CounterNextResponse.parse(await res.json())).toEqual({ value });
    }

    // Utilizatorul B are propriile sale contoare independente
    const bProtocolRes = await tB.post('/api/counters/protocol/next');
    expect(bProtocolRes.status).toBe(200);
    expect(CounterNextResponse.parse(await bProtocolRes.json())).toMatchObject({
      value: 1,
      allocationId: expect.any(String),
    });

    const bClientRes = await tB.post('/api/counters/client/next');
    expect(bClientRes.status).toBe(200);
    expect(CounterNextResponse.parse(await bClientRes.json())).toEqual({ value: 1 });
  });

  it('izolare RLS pe tabela counters direct în DB cu terafolio_app și prin HTTP API', async () => {
    const appUrl = requireEnv('TEST_DATABASE_URL');
    const adminUrl = requireEnv('TEST_ADMIN_URL');
    await truncateAll(adminUrl);

    const appConn = createDb(appUrl);
    const adminConn = createDb(adminUrl);

    try {
      // Verifică ENABLE + FORCE ROW LEVEL SECURITY pe tabela counters
      const rlsRes = await adminConn.pool.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        "select relname, relrowsecurity, relforcerowsecurity from pg_class where relname = 'counters'",
      );
      expect(rlsRes.rows).toEqual([
        { relname: 'counters', relrowsecurity: true, relforcerowsecurity: true },
      ]);

      const userA = await insertUser(adminConn.db);
      const userB = await insertUser(adminConn.db);

      await withUser(appConn.db, userA, (tx) =>
        tx.insert(counters).values({
          userId: userA,
          name: 'protocol',
          value: 5,
        }),
      );

      // User A vede propriul rând, user B vede 0 rânduri, fără withUser întoarce 0 rânduri
      expect(await withUser(appConn.db, userA, (tx) => tx.select().from(counters))).toEqual([
        { userId: userA, name: 'protocol', value: 5, allocationId: null },
      ]);
      expect(await withUser(appConn.db, userB, (tx) => tx.select().from(counters))).toEqual([]);
      expect(await appConn.db.select().from(counters)).toEqual([]);

      // WITH CHECK respinge inserarea cu user_id străin
      await expectPgError(
        withUser(appConn.db, userA, (tx) =>
          tx.insert(counters).values({
            userId: userB,
            name: 'client',
            value: 1,
          }),
        ),
        { code: '42501', message: /row-level security/ },
      );

      // CHECK constraint respinge nume invalid
      await expectPgError(
        withUser(appConn.db, userA, (tx) =>
          tx.insert(counters).values({
            userId: userA,
            name: 'invalid' as 'protocol',
            value: 1,
          }),
        ),
        { code: '23514', message: /counters_name_check/ },
      );
    } finally {
      await appConn.pool.end();
      await adminConn.pool.end();
    }

    // Izolare prin HTTP API: B nu poate elibera contorul lui A
    const tA = await makeApp();
    const tB = tA.withJar();
    await onboardFull(tA, 'counters-iso-a@exemplu.ro');
    await onboardFull(tB, 'counters-iso-b@exemplu.ro');

    const nextA = await tA.post('/api/counters/protocol/next');
    const grant = CounterNextResponse.parse(await nextA.json());
    expect(grant.value).toBe(1);

    const releaseByB = await tB.post('/api/counters/protocol/release', grant);
    expect(releaseByB.status).toBe(200);
    expect(CounterReleaseResponse.parse(await releaseByB.json())).toEqual({
      released: false,
      value: 0,
    });

    // Contorul lui A rămâne la 1, deci următorul next pentru A este 2
    const nextA2 = await tA.post('/api/counters/protocol/next');
    expect(CounterNextResponse.parse(await nextA2.json())).toMatchObject({ value: 2 });
  });

  it('10 cereri concurente POST /api/counters/protocol/next întorc exact 1..10 fără duplicate', async () => {
    const t = await makeApp();
    await onboardFull(t, 'counters-concurrent@exemplu.ro');

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => t.post('/api/counters/protocol/next')),
    );

    const values: number[] = [];
    for (const res of responses) {
      expect(res.status).toBe(200);
      values.push(CounterNextResponse.parse(await res.json()).value);
    }

    const sorted = [...values].sort((a, b) => a - b);
    expect(sorted).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('POST /api/counters/:name/ensure ridică contorul (niciodată nu-l scade) și anulează eliberarea veche', async () => {
    const t = await makeApp();
    await onboardFull(t, 'counters-ensure@exemplu.ro');
    const ensure = async (name: string, atLeast: number) =>
      CounterEnsureResponse.parse(
        await (await t.post(`/api/counters/${name}/ensure`, { atLeast })).json(),
      );
    const grant = CounterNextResponse.parse(
      await (await t.post('/api/counters/protocol/next')).json(),
    );
    expect(await ensure('protocol', 7)).toEqual({ value: 7 });
    expect(await ensure('protocol', 3)).toEqual({ value: 7 });
    // The grant handed out before the raise can no longer pull the counter back down.
    const release = CounterReleaseResponse.parse(
      await (await t.post('/api/counters/protocol/release', grant)).json(),
    );
    expect(release.released).toBe(false);
    const next = CounterNextResponse.parse(
      await (await t.post('/api/counters/protocol/next')).json(),
    );
    expect(next.value).toBe(8);

    expect(await ensure('client', 4)).toEqual({ value: 4 });
    const client = CounterNextResponse.parse(
      await (await t.post('/api/counters/client/next')).json(),
    );
    expect(client.value).toBe(5);
    expect((await t.post('/api/counters/client/ensure', { atLeast: 0 })).status).toBe(400);
    expect((await t.post('/api/counters/altceva/ensure', { atLeast: 2 })).status).toBe(400);
  });

  it('POST /api/counters/protocol/release pe ultimul număr decrementează și următorul next îl reutilizează', async () => {
    const t = await makeApp();
    await onboardFull(t, 'counters-release-latest@exemplu.ro');

    const next = async () =>
      CounterNextResponse.parse(await (await t.post('/api/counters/protocol/next')).json());
    const release = async (grant: CounterNextResponse) =>
      CounterReleaseResponse.parse(
        await (await t.post('/api/counters/protocol/release', grant)).json(),
      );
    const first = await next();
    expect(first).toEqual({ value: 1, allocationId: expect.any(String) });
    expect(await release(first)).toEqual({ released: true, value: 0 });
    const replacement = await next();
    expect(replacement.value).toBe(1);
    expect(replacement.allocationId).not.toBe(first.allocationId);
    expect(await release(first)).toEqual({ released: false, value: 1 });
    const second = await next();
    expect(second.value).toBe(2);
    expect(await release(second)).toEqual({ released: true, value: 1 });
    expect(await release(replacement)).toEqual({ released: false, value: 1 });
  });

  it('POST /api/counters/protocol/release pe un număr mai vechi nu modifică contorul', async () => {
    const t = await makeApp();
    await onboardFull(t, 'counters-release-older@exemplu.ro');

    // Eliberare când contorul nu există încă → { released: false, value: 0 }
    const emptyRelease = await t.post('/api/counters/protocol/release', {
      value: 1,
      allocationId: randomUUID(),
    });
    expect(emptyRelease.status).toBe(200);
    expect(CounterReleaseResponse.parse(await emptyRelease.json())).toEqual({
      released: false,
      value: 0,
    });

    await t.post('/api/counters/protocol/next'); // 1
    const older = CounterNextResponse.parse(
      await (await t.post('/api/counters/protocol/next')).json(),
    );
    await t.post('/api/counters/protocol/next'); // 3

    const olderRelease = await t.post('/api/counters/protocol/release', older);
    expect(olderRelease.status).toBe(200);
    expect(CounterReleaseResponse.parse(await olderRelease.json())).toEqual({
      released: false,
      value: 3,
    });

    // Următorul next este 4 (contorul nu a fost modificat)
    const nextRes = await t.post('/api/counters/protocol/next');
    expect(nextRes.status).toBe(200);
    expect(CounterNextResponse.parse(await nextRes.json())).toMatchObject({ value: 4 });
  });

  it('POST /api/counters/client/release → 404 not_found și POST /api/counters/unknown/next → 400 invalid_input', async () => {
    const t = await makeApp();
    await onboardFull(t, 'counters-invalid@exemplu.ro');

    const clientRelease = await t.post('/api/counters/client/release', { value: 1 });
    expect(clientRelease.status).toBe(404);
    expect(ApiErrorSchema.parse(await clientRelease.json())).toEqual({ error: 'not_found' });

    const unknownNext = await t.post('/api/counters/unknown/next');
    expect(unknownNext.status).toBe(400);
    expect(ApiErrorSchema.parse(await unknownNext.json())).toEqual({ error: 'invalid_input' });

    const badReleaseBody = await t.post('/api/counters/protocol/release', { value: 0 });
    expect(badReleaseBody.status).toBe(400);
    expect(ApiErrorSchema.parse(await badReleaseBody.json())).toEqual({ error: 'invalid_input' });

    const tooBig = await t.post('/api/counters/protocol/release', JSON.stringify({ value: 1 }), {
      'Content-Type': 'application/json',
      'Content-Length': String(MAX_AUTH_BODY_BYTES + 1),
    });
    expect(tooBig.status).toBe(413);
    expect(ApiErrorSchema.parse(await tooBig.json())).toEqual({ error: 'payload_too_large' });
  });

  it('sesiune onboarding → 403 onboarding_required, neautentificat → 401 unauthorized, X-Terafolio-User greșit → 401', async () => {
    const t = await makeApp();
    const unauth = t.withJar();

    const unauthNext = await unauth.post('/api/counters/protocol/next');
    expect(unauthNext.status).toBe(401);
    expect(ApiErrorSchema.parse(await unauthNext.json())).toEqual({ error: 'unauthorized' });

    const unauthRelease = await unauth.post('/api/counters/protocol/release', { value: 1 });
    expect(unauthRelease.status).toBe(401);
    expect(ApiErrorSchema.parse(await unauthRelease.json())).toEqual({ error: 'unauthorized' });

    await registerAndVerify(t, 'counters-onboarding@exemplu.ro');

    const onboardNext = await t.post('/api/counters/protocol/next');
    expect(onboardNext.status).toBe(403);
    expect(ApiErrorSchema.parse(await onboardNext.json())).toEqual({
      error: 'onboarding_required',
    });

    const onboardRelease = await t.post('/api/counters/protocol/release', { value: 1 });
    expect(onboardRelease.status).toBe(403);
    expect(ApiErrorSchema.parse(await onboardRelease.json())).toEqual({
      error: 'onboarding_required',
    });

    const tFull = t.withJar();
    await onboardFull(tFull, 'counters-stale-tab@exemplu.ro');
    const staleTab = await tFull.post('/api/counters/client/next', undefined, {
      'X-Terafolio-User': randomUUID(),
    });
    expect(staleTab.status).toBe(401);
  });

  it('rate limit depășit → 429 rate_limited cu retryAfterSec', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'counters-rl@exemplu.ro');

    await t.db.insert(rateLimits).values({
      key: `counters:${body.userId}`,
      windowStart: t.clock.now(),
      count: 120,
    });

    const limitedNext = await t.post('/api/counters/protocol/next');
    expect(limitedNext.status).toBe(429);
    const errNext = ApiErrorSchema.parse(await limitedNext.json());
    expect(errNext.error).toBe('rate_limited');
    expect(errNext.retryAfterSec).toBeGreaterThan(0);
    expect(limitedNext.headers.get('retry-after')).toBe(String(errNext.retryAfterSec));

    const limitedRelease = await t.post('/api/counters/protocol/release', { value: 1 });
    expect(limitedRelease.status).toBe(429);
    const errRelease = ApiErrorSchema.parse(await limitedRelease.json());
    expect(errRelease.error).toBe('rate_limited');
    expect(errRelease.retryAfterSec).toBeGreaterThan(0);
    expect(limitedRelease.headers.get('retry-after')).toBe(String(errRelease.retryAfterSec));
  });
});
