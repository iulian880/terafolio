import { randomBytes, randomUUID } from 'node:crypto';
import { ApiErrorSchema, b64u, type Envelope, PullResponse, PushResponse } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { rateLimits, users } from '../src/db/schema.js';
import { HttpError } from '../src/errors.js';
import { SyncEvents } from '../src/sync/events.js';
import { readLimitedText } from '../src/sync/routes.js';
import { onboardFull, registerAndVerify } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

function makeEnvelope(ctByteLength = 48): Envelope {
  return {
    v: 1,
    iv: b64u.encode(randomBytes(12)),
    ct: b64u.encode(randomBytes(ctByteLength)),
  };
}

async function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs = 2000,
): Promise<{ done: boolean; text: string }> {
  const decoder = new TextDecoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout (${timeoutMs} ms) așteptând un chunk SSE`));
        }, timeoutMs);
      }),
    ]);
    return {
      done: result.done,
      text: result.value ? decoder.decode(result.value) : '',
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function readSseUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  predicate: (accumulated: string) => boolean,
  timeoutMs = 2000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let accumulated = '';
  while (!predicate(accumulated)) {
    const remaining = Math.max(10, deadline - Date.now());
    const chunk = await readChunkWithTimeout(reader, remaining);
    accumulated += chunk.text;
    if (chunk.done) {
      break;
    }
  }
  return accumulated;
}

describe('Sync API (push, pull, SSE & SyncEvents)', () => {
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

  it('rejects a stale tab after an account switch', async () => {
    const app = await makeApp();
    await onboardFull(app, 'tab@exemplu.ro');
    const headers = { 'X-Terafolio-User': randomUUID() };
    expect((await app.get('/api/sync/pull?since=0', headers)).status).toBe(401);
    expect((await app.post('/api/sync/push', { changes: [] }, headers)).status).toBe(401);
  });
  it('push new record → ok seq 1; pull since 0 returns it', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-basic@exemplu.ro');

    const recordId = randomUUID();
    const env = makeEnvelope(64);

    const pushRes = await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 0, envelope: env, deleted: false }],
    });
    expect(pushRes.status).toBe(200);
    const pushed = PushResponse.parse(await pushRes.json());
    expect(pushed).toEqual({
      results: [{ id: recordId, status: 'ok', seq: 1 }],
    });

    const pullRes = await t.get('/api/sync/pull?since=0');
    expect(pullRes.status).toBe(200);
    const pulled = PullResponse.parse(await pullRes.json());
    expect(pulled).toEqual({
      records: [{ id: recordId, seq: 1, envelope: env, deleted: false }],
      lastSeq: 1,
      hasMore: false,
    });

    const pullUpToDateRes = await t.get('/api/sync/pull?since=1');
    expect(pullUpToDateRes.status).toBe(200);
    expect(PullResponse.parse(await pullUpToDateRes.json())).toEqual({
      records: [],
      lastSeq: 1,
      hasMore: false,
    });
  });

  it('stale baseSeq → conflict with current version, nothing written', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'sync-conflict@exemplu.ro');

    const recordId = randomUUID();
    const env1 = makeEnvelope(32);
    const env2 = makeEnvelope(48);
    const envStale = makeEnvelope(96);

    const p1 = await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 0, envelope: env1, deleted: false }],
    });
    expect(p1.status).toBe(200);

    const p2 = await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 1, envelope: env2, deleted: false }],
    });
    expect(p2.status).toBe(200);
    expect(PushResponse.parse(await p2.json())).toEqual({
      results: [{ id: recordId, status: 'ok', seq: 2 }],
    });

    const missingId = randomUUID();
    const staleRes = await t.post('/api/sync/push', {
      changes: [
        { id: recordId, baseSeq: 1, envelope: envStale, deleted: false },
        { id: missingId, baseSeq: 5, envelope: envStale, deleted: false },
      ],
    });
    expect(staleRes.status).toBe(200);
    expect(PushResponse.parse(await staleRes.json())).toEqual({
      results: [
        {
          id: recordId,
          status: 'conflict',
          current: { seq: 2, envelope: env2, deleted: false },
        },
        {
          id: missingId,
          status: 'conflict',
          current: { seq: 0, envelope: null, deleted: true },
        },
      ],
    });

    const [userRow] = await t.db
      .select({ lastSeq: users.lastSeq, storageBytes: users.storageBytes })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(userRow).toEqual({ lastSeq: 2, storageBytes: env2.ct.length });

    const pullRes = await t.get('/api/sync/pull?since=0');
    expect(PullResponse.parse(await pullRes.json())).toEqual({
      records: [{ id: recordId, seq: 2, envelope: env2, deleted: false }],
      lastSeq: 2,
      hasMore: false,
    });
  });

  it('seq is monotonic per user across pushes and independent between users', async () => {
    const tA = await makeApp();
    const tB = tA.withJar();

    await onboardFull(tA, 'sync-mono-a@exemplu.ro');
    await onboardFull(tB, 'sync-mono-b@exemplu.ro');

    const idA1 = randomUUID();
    const idA2 = randomUUID();
    const idB1 = randomUUID();

    const pushA1 = PushResponse.parse(
      await (
        await tA.post('/api/sync/push', {
          changes: [
            { id: idA1, baseSeq: 0, envelope: makeEnvelope(), deleted: false },
            { id: idA2, baseSeq: 0, envelope: makeEnvelope(), deleted: false },
          ],
        })
      ).json(),
    );
    expect(pushA1.results).toEqual([
      { id: idA1, status: 'ok', seq: 1 },
      { id: idA2, status: 'ok', seq: 2 },
    ]);

    const pushB1 = PushResponse.parse(
      await (
        await tB.post('/api/sync/push', {
          changes: [{ id: idB1, baseSeq: 0, envelope: makeEnvelope(), deleted: false }],
        })
      ).json(),
    );
    expect(pushB1.results).toEqual([{ id: idB1, status: 'ok', seq: 1 }]);

    const pushA2 = PushResponse.parse(
      await (
        await tA.post('/api/sync/push', {
          changes: [{ id: idA1, baseSeq: 1, envelope: makeEnvelope(), deleted: false }],
        })
      ).json(),
    );
    expect(pushA2.results).toEqual([{ id: idA1, status: 'ok', seq: 3 }]);
  });

  it('user B cannot pull or overwrite user A records (same id)', async () => {
    const tA = await makeApp();
    const tB = tA.withJar();

    await onboardFull(tA, 'sync-iso-a@exemplu.ro');
    await onboardFull(tB, 'sync-iso-b@exemplu.ro');

    const sharedId = randomUUID();
    const envA = makeEnvelope(40);
    const envB = makeEnvelope(56);

    const pushA = await tA.post('/api/sync/push', {
      changes: [{ id: sharedId, baseSeq: 0, envelope: envA, deleted: false }],
    });
    expect(pushA.status).toBe(200);

    const pullBBefore = PullResponse.parse(await (await tB.get('/api/sync/pull?since=0')).json());
    expect(pullBBefore).toEqual({ records: [], lastSeq: 0, hasMore: false });

    const pushB = PushResponse.parse(
      await (
        await tB.post('/api/sync/push', {
          changes: [{ id: sharedId, baseSeq: 0, envelope: envB, deleted: false }],
        })
      ).json(),
    );
    expect(pushB).toEqual({
      results: [{ id: sharedId, status: 'ok', seq: 1 }],
    });

    const pullA = PullResponse.parse(await (await tA.get('/api/sync/pull?since=0')).json());
    expect(pullA).toEqual({
      records: [{ id: sharedId, seq: 1, envelope: envA, deleted: false }],
      lastSeq: 1,
      hasMore: false,
    });

    const pullB = PullResponse.parse(await (await tB.get('/api/sync/pull?since=0')).json());
    expect(pullB).toEqual({
      records: [{ id: sharedId, seq: 1, envelope: envB, deleted: false }],
      lastSeq: 1,
      hasMore: false,
    });
  });

  it('tombstone: deleted true with null envelope', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-tombstone@exemplu.ro');

    const recordId = randomUUID();
    await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 0, envelope: makeEnvelope(), deleted: false }],
    });

    const delRes = await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 1, envelope: null, deleted: true }],
    });
    expect(delRes.status).toBe(200);
    expect(PushResponse.parse(await delRes.json())).toEqual({
      results: [{ id: recordId, status: 'ok', seq: 2 }],
    });

    const pullRes = await t.get('/api/sync/pull?since=0');
    expect(PullResponse.parse(await pullRes.json())).toEqual({
      records: [{ id: recordId, seq: 2, envelope: null, deleted: true }],
      lastSeq: 2,
      hasMore: false,
    });
  });

  it('pull paginates with hasMore', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-page@exemplu.ro');

    const id1 = randomUUID();
    const id2 = randomUUID();
    const id3 = randomUUID();
    const env1 = makeEnvelope();
    const env2 = makeEnvelope();
    const env3 = makeEnvelope();

    const pushRes = await t.post('/api/sync/push', {
      changes: [
        { id: id1, baseSeq: 0, envelope: env1, deleted: false },
        { id: id2, baseSeq: 0, envelope: env2, deleted: false },
        { id: id3, baseSeq: 0, envelope: env3, deleted: false },
      ],
    });
    expect(pushRes.status).toBe(200);

    const page1 = PullResponse.parse(await (await t.get('/api/sync/pull?since=0&limit=2')).json());
    expect(page1).toEqual({
      records: [
        { id: id1, seq: 1, envelope: env1, deleted: false },
        { id: id2, seq: 2, envelope: env2, deleted: false },
      ],
      lastSeq: 2,
      hasMore: true,
    });

    const page2 = PullResponse.parse(await (await t.get('/api/sync/pull?since=2&limit=2')).json());
    expect(page2).toEqual({
      records: [{ id: id3, seq: 3, envelope: env3, deleted: false }],
      lastSeq: 3,
      hasMore: false,
    });
  });

  it('SyncEvents notifies subscribers of the same user only', () => {
    const events = new SyncEvents();
    const seenA: number[] = [];
    const seenB: number[] = [];

    const unsubThrowing = events.subscribe('user-a', () => {
      throw new Error('subscriber error');
    });
    const unsubA = events.subscribe('user-a', (seq) => {
      seenA.push(seq);
    });
    const unsubB = events.subscribe('user-b', (seq) => {
      seenB.push(seq);
    });

    events.publish('user-a', 7);
    expect(seenA).toEqual([7]);
    expect(seenB).toEqual([]);

    events.publish('user-b', 3);
    expect(seenA).toEqual([7]);
    expect(seenB).toEqual([3]);

    // Idempotent unsubscribe & no notifications after unsubscribe
    unsubThrowing();
    unsubThrowing();
    unsubA();
    unsubA();
    events.publish('user-a', 8);
    expect(seenA).toEqual([7]);
    expect(events.listenerCount('user-a')).toBe(0);

    unsubB();
    events.publish('user-b', 4);
    expect(seenB).toEqual([3]);
    expect(events.listenerCount()).toBe(0);
  });

  it('events endpoint responds text/event-stream with hello', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-sse-hello@exemplu.ro');

    await t.post('/api/sync/push', {
      changes: [{ id: randomUUID(), baseSeq: 0, envelope: makeEnvelope(), deleted: false }],
    });

    const res = await t.get('/api/sync/events');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    if (!res.body) {
      throw new Error('Răspunsul SSE nu are body');
    }

    const reader = res.body.getReader();
    try {
      const helloText = await readSseUntil(reader, (acc) => acc.includes('event: hello'));
      expect(helloText).toContain('event: hello');
      expect(helloText).toContain('data: 1');
    } finally {
      await reader.cancel();
    }

    expect(t.events.listenerCount()).toBe(0);
  });

  it('events endpoint receives changed on push for same user and not for another user', async () => {
    const tA = await makeApp();
    const tB = tA.withJar();

    await onboardFull(tA, 'sync-sse-a@exemplu.ro');
    await onboardFull(tB, 'sync-sse-b@exemplu.ro');

    const res = await tA.get('/api/sync/events');
    expect(res.status).toBe(200);
    if (!res.body) {
      throw new Error('Răspunsul SSE nu are body');
    }

    const reader = res.body.getReader();
    try {
      const helloText = await readSseUntil(reader, (acc) => acc.includes('event: hello'));
      expect(helloText).toContain('data: 0');

      // User B pushes — must NOT notify user A
      const envB = makeEnvelope(64);
      const pushB = await tB.post('/api/sync/push', {
        changes: [{ id: randomUUID(), baseSeq: 0, envelope: envB, deleted: false }],
      });
      expect(pushB.status).toBe(200);

      // User A pushes — MUST notify user A with lastSeq=1 and NO ciphertext
      const envA = makeEnvelope(64);
      const pushA = await tA.post('/api/sync/push', {
        changes: [{ id: randomUUID(), baseSeq: 0, envelope: envA, deleted: false }],
      });
      expect(pushA.status).toBe(200);

      const changedText = await readSseUntil(reader, (acc) => acc.includes('event: changed'));
      expect(changedText).toContain('event: changed');
      expect(changedText).toContain('data: 1');
      expect(changedText).not.toContain(envA.ct);
      expect(changedText).not.toContain(envB.ct);
    } finally {
      await reader.cancel();
    }

    expect(tA.events.listenerCount()).toBe(0);
  });

  it('conflict-only push does not publish SSE changed event', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'sync-conflict-no-sse@exemplu.ro');

    const observed: number[] = [];
    const unsub = t.events.subscribe(body.userId, (seq) => {
      observed.push(seq);
    });

    try {
      const res = await t.post('/api/sync/push', {
        changes: [{ id: randomUUID(), baseSeq: 99, envelope: makeEnvelope(), deleted: false }],
      });
      expect(res.status).toBe(200);
      expect(observed).toEqual([]);
    } finally {
      unsub();
    }
  });

  it('push enforces 600/min per-user rate limit and streaming body byte cap', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'sync-rl@exemplu.ro');

    await t.db.insert(rateLimits).values({
      key: `sync-push:${body.userId}`,
      windowStart: t.clock.now(),
      count: 600,
    });

    const limited = await t.post('/api/sync/push', {
      changes: [{ id: randomUUID(), baseSeq: 0, envelope: makeEnvelope(), deleted: false }],
    });
    expect(limited.status).toBe(429);
    const parsedErr = ApiErrorSchema.parse(await limited.json());
    expect(parsedErr.error).toBe('rate_limited');
    expect(parsedErr.retryAfterSec).toBeGreaterThan(0);
    expect(limited.headers.get('retry-after')).toBe(String(parsedErr.retryAfterSec));

    // Streaming cap stops reading once limit is exceeded (chunked without Content-Length)
    let chunksPulled = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 10) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(64));
      },
    });
    const req = new Request('http://localhost/api/sync/push', {
      method: 'POST',
      body: hugeStream,
      duplex: 'half',
    } as RequestInit);

    let caught: unknown;
    try {
      await readLimitedText(req, 100);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpError);
    expect(caught).toMatchObject({
      status: 413,
      code: 'payload_too_large',
    });
    expect(chunksPulled).toBeLessThanOrEqual(2);
  });

  it('onboarding session gets 403 on sync routes', async () => {
    const t = await makeApp();
    const unauth = t.withJar();

    const unauthPull = await unauth.get('/api/sync/pull?since=0');
    expect(unauthPull.status).toBe(401);
    expect(ApiErrorSchema.parse(await unauthPull.json())).toEqual({ error: 'unauthorized' });

    await registerAndVerify(t, 'sync-onboarding@exemplu.ro');

    const pushRes = await t.post('/api/sync/push', {
      changes: [{ id: randomUUID(), baseSeq: 0, envelope: makeEnvelope(), deleted: false }],
    });
    expect(pushRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await pushRes.json())).toEqual({ error: 'onboarding_required' });

    const pullRes = await t.get('/api/sync/pull?since=0');
    expect(pullRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await pullRes.json())).toEqual({ error: 'onboarding_required' });

    const eventsRes = await t.get('/api/sync/events');
    expect(eventsRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await eventsRes.json())).toEqual({ error: 'onboarding_required' });
  });

  it('storage_bytes updates correctly on create, update, and tombstone', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'sync-storage@exemplu.ro');

    const readStorage = async (): Promise<number> => {
      const [row] = await t.db
        .select({ storageBytes: users.storageBytes })
        .from(users)
        .where(eq(users.id, body.userId));
      return row?.storageBytes ?? -1;
    };

    expect(await readStorage()).toBe(0);

    const recordId = randomUUID();
    const env1 = makeEnvelope(48);
    await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 0, envelope: env1, deleted: false }],
    });
    expect(await readStorage()).toBe(env1.ct.length);

    const env2 = makeEnvelope(120);
    await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 1, envelope: env2, deleted: false }],
    });
    expect(await readStorage()).toBe(env2.ct.length);

    await t.post('/api/sync/push', {
      changes: [{ id: recordId, baseSeq: 2, envelope: null, deleted: true }],
    });
    expect(await readStorage()).toBe(0);
  });

  it('push rejects Content-Length > 30MB with 413 payload_too_large and invalid input with 400', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-limits@exemplu.ro');

    const tooBig = await t.post('/api/sync/push', JSON.stringify({ changes: [] }), {
      'Content-Type': 'application/json',
      'Content-Length': String(30 * 1024 * 1024 + 1),
    });
    expect(tooBig.status).toBe(413);
    expect(ApiErrorSchema.parse(await tooBig.json())).toEqual({ error: 'payload_too_large' });

    const badJson = await t.post('/api/sync/push', '{invalid-json', {
      'Content-Type': 'application/json',
    });
    expect(badJson.status).toBe(400);
    expect(ApiErrorSchema.parse(await badJson.json())).toEqual({ error: 'invalid_input' });

    const badQuery = await t.get('/api/sync/pull?since=-1');
    expect(badQuery.status).toBe(400);
    expect(ApiErrorSchema.parse(await badQuery.json())).toEqual({ error: 'invalid_input' });
  });

  it('duplicate id in same push batch applies sequentially deterministically', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-dup@exemplu.ro');

    const recordId = randomUUID();
    const env1 = makeEnvelope(32);
    const env2 = makeEnvelope(64);
    const env3 = makeEnvelope(80);

    const batchRes = await t.post('/api/sync/push', {
      changes: [
        { id: recordId, baseSeq: 0, envelope: env1, deleted: false },
        { id: recordId, baseSeq: 1, envelope: env2, deleted: false },
        { id: recordId, baseSeq: 1, envelope: env3, deleted: false },
      ],
    });
    expect(batchRes.status).toBe(200);
    expect(PushResponse.parse(await batchRes.json())).toEqual({
      results: [
        { id: recordId, status: 'ok', seq: 1 },
        { id: recordId, status: 'ok', seq: 2 },
        {
          id: recordId,
          status: 'conflict',
          current: { seq: 2, envelope: env2, deleted: false },
        },
      ],
    });
  });

  it('concurrent pushes for the same user and record serialize via FOR UPDATE (one ok, one conflict)', async () => {
    const t = await makeApp();
    await onboardFull(t, 'sync-concurrent@exemplu.ro');

    const recordId = randomUUID();
    const env1 = makeEnvelope(40);
    const env2 = makeEnvelope(56);

    const [res1, res2] = await Promise.all([
      t.post('/api/sync/push', {
        changes: [{ id: recordId, baseSeq: 0, envelope: env1, deleted: false }],
      }),
      t.post('/api/sync/push', {
        changes: [{ id: recordId, baseSeq: 0, envelope: env2, deleted: false }],
      }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const p1 = PushResponse.parse(await res1.json());
    const p2 = PushResponse.parse(await res2.json());
    const combined = [...p1.results, ...p2.results];

    const oks = combined.filter((r) => r.status === 'ok');
    const conflicts = combined.filter((r) => r.status === 'conflict');

    expect(oks).toHaveLength(1);
    expect(oks[0]).toEqual({ id: recordId, status: 'ok', seq: 1 });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.current.seq).toBe(1);
    expect(conflicts[0]?.current.deleted).toBe(false);
  });
});
