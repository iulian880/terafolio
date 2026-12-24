import { randomUUID } from 'node:crypto';
import { PortalOwnerResult, PortalReplies, PortalView } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession, SESSION_COOKIE } from '../src/auth/session.js';
import { withUser } from '../src/db/client.js';
import { portals, rateLimits, users } from '../src/db/schema.js';
import { runMaintenance } from '../src/jobs.js';
import { ENUMERATION_FLOOR_MS } from '../src/security/latency.js';
import { randomToken } from '../src/security/server-crypto.js';
import { pushChanges } from '../src/sync/service.js';
import { insertUser, makeTestEnvelope } from './helpers/db.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const OWNER = '/api/portal/owner';
const GUEST = '/api/portal/guest';
const REPLIES = '/api/portal/replies';
const DAY = 86_400_000;

async function credentials(t: TestApp, userId: string, stage: 'full' | 'onboarding' = 'full') {
  const token = await createSession(
    t.db,
    userId,
    stage,
    { ip: '127.0.0.1', ua: 'Synthetic' },
    t.clock.now(),
    '90',
  );
  return { Cookie: SESSION_COOKIE + '=' + token, 'X-Terafolio-User': userId };
}

async function sync(t: TestApp, userId: string, id: string, baseSeq: number, deleted = false) {
  const { results } = await pushChanges(
    t.db,
    t.events,
    userId,
    [{ id, baseSeq, deleted, envelope: deleted ? null : makeTestEnvelope() }],
    t.clock.now(),
  );
  expect(results[0]?.status).toBe('ok');
}

async function scenario(t: TestApp) {
  const userId = await insertUser(t.db, { emailVerifiedAt: t.clock.now() });
  const recordId = randomUUID();
  await sync(t, userId, recordId, 0);
  const headers = await credentials(t, userId);
  const locator = randomToken(),
    proof = randomToken(),
    wrap = makeTestEnvelope(),
    page = makeTestEnvelope();
  const owner = (body: unknown) => t.post(OWNER, body, headers);
  const create = { op: 'create', recordId, locator, proof, wrap, page, days: 7 };
  const open = { op: 'open', locator, proof };
  const read = { op: 'read', recordId };
  const revoke = { op: 'revoke', recordId, locator, revision: 1 };
  const stored = () =>
    withUser(t.db, userId, (tx) => tx.select({ locator: portals.locator }).from(portals));
  return { userId, recordId, headers, owner, create, open, read, revoke, stored };
}

async function hidden(res: Response) {
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'not_found' });
}

describe('encrypted patient portal', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(async () => {
    await t.close();
  });

  it('keeps wrap and record id private, persists the reply across edits and invalidates revoked links', async () => {
    const { owner, create, open, read, revoke, headers } = await scenario(t);
    const { recordId, locator, wrap, page } = create;
    const expiresAt = new Date(t.clock.now().getTime() + 7 * DAY).toISOString();
    const view = { locator, page, expiresAt, revision: 1, reply: null };
    expect(await (await owner(read)).json()).toEqual({ portal: null });
    const first = await owner(create);
    expect(first.status).toBe(200);
    expect(PortalOwnerResult.parse(await first.json())).toEqual({
      portal: { ...view, recordId, wrap },
    });
    expect((await owner(create)).status).toBe(409);

    const res = await t.post(GUEST, open);
    expect(res.status).toBe(200);
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(PortalView.parse(await res.json())).toEqual(view);
    const reply = makeTestEnvelope();
    const answer = { ...open, op: 'reply', revision: 1, reply };
    // Even a therapist's cookie cannot upgrade a guest request.
    const answered = await t.post(GUEST, answer, headers);
    expect(PortalView.parse(await answered.json())).toEqual({ ...view, revision: 2, reply });
    expect((await t.post(GUEST, answer)).status).toBe(409);
    expect((await owner(revoke)).status).toBe(409);
    const publish = { op: 'publish', recordId, locator, page: makeTestEnvelope(), revision: 2 };
    const updated = { ...view, page: publish.page, reply, revision: 3 };
    const published = await owner(publish);
    expect(PortalOwnerResult.parse(await published.json())).toEqual({
      portal: { ...updated, recordId, wrap },
    });
    expect((await owner(publish)).status).toBe(409);
    expect(await (await owner(read)).json()).toEqual({ portal: { ...updated, recordId, wrap } });
    expect(await (await t.post(GUEST, open)).json()).toEqual(updated);
    expect(await (await owner({ ...revoke, revision: 3 })).json()).toEqual({ portal: null });
    await hidden(await t.post(GUEST, open));
    await hidden(await t.post(GUEST, { ...answer, revision: 3 }));
  });

  it('accepts only a verified full session for the intended owner and a synced record', async () => {
    const { userId, create, headers, owner } = await scenario(t);
    expect((await t.post(OWNER, create)).status).toBe(401);
    expect((await t.post(OWNER, create, { Cookie: headers.Cookie })).status).toBe(403);
    expect(
      (await t.post(OWNER, create, { ...headers, 'X-Terafolio-User': randomUUID() })).status,
    ).toBe(401);
    expect((await t.post(OWNER, create, await credentials(t, userId, 'onboarding'))).status).toBe(
      403,
    );
    await hidden(await owner({ ...create, recordId: randomUUID() }));
    await t.db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, userId));
    expect((await owner(create)).status).toBe(403);
  });

  it('isolates tenants even for identical record IDs and restricts database projections and writes', async () => {
    const { userId, create, recordId, owner, read, revoke, stored } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    const other = await insertUser(t.db, { emailVerifiedAt: t.clock.now() });
    const otherHeaders = await credentials(t, other);
    await hidden(await t.post(OWNER, read, otherHeaders));
    await sync(t, other, recordId, 0);
    expect(await (await t.post(OWNER, read, otherHeaders)).json()).toEqual({ portal: null });
    await hidden(await t.post(OWNER, revoke, otherHeaders));
    await hidden(
      await t.post(OWNER, { ...revoke, op: 'publish', page: makeTestEnvelope() }, otherHeaders),
    );
    expect(await t.db.select({ locator: portals.locator }).from(portals)).toEqual([]);
    expect(
      await withUser(t.db, other, (tx) => tx.select({ locator: portals.locator }).from(portals)),
    ).toEqual([]);
    expect(await stored()).toEqual([{ locator: create.locator }]);
    await expect(
      withUser(t.db, userId, (tx) => tx.select({ hash: portals.proofHash }).from(portals)),
    ).rejects.toThrow();
    await expect(
      withUser(t.db, userId, (tx) =>
        tx
          .update(portals)
          .set({ reply: makeTestEnvelope(), revision: 2 })
          .where(eq(portals.recordId, recordId)),
      ),
    ).rejects.toThrow();
    expect(await (await owner(read)).json()).toMatchObject({
      portal: { revision: 1, reply: null },
    });
  });

  it('gives indistinguishable responses for unknown, invalid, disabled and deleted credentials', async () => {
    const { userId, create, open, owner, stored } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    await hidden(await t.post(GUEST, { ...open, locator: randomToken() }));
    await hidden(await t.post(GUEST, { ...open, proof: randomToken() }));
    await hidden(await t.post(GUEST, { ...open, proof: 'bad' }));
    await hidden(
      await t.post(GUEST, {
        ...open,
        op: 'reply',
        proof: randomToken(),
        revision: 2,
        reply: makeTestEnvelope(),
      }),
    );
    await t.db.update(users).set({ disabledAt: t.clock.now() }).where(eq(users.id, userId));
    await hidden(await t.post(GUEST, open));
    expect(t.latency.sleeps.slice(-5)).toEqual(Array<number>(5).fill(ENUMERATION_FLOOR_MS));
    await t.db.delete(users).where(eq(users.id, userId));
    expect(await stored()).toEqual([]);
    await hidden(await t.post(GUEST, open));
  });

  it('invalidates the link on sync deletion and never resurrects it on restore', async () => {
    const { userId, recordId, create, open, owner, read, stored } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    await sync(t, userId, recordId, 1, true);
    expect(await stored()).toEqual([]);
    await hidden(await t.post(GUEST, open));
    await hidden(await owner(create));
    await sync(t, userId, recordId, 2);
    expect(await (await owner(read)).json()).toEqual({ portal: null });
    await hidden(await t.post(GUEST, open));
  });

  it('stops access exactly at expiry and deletes expired rows via maintenance', async () => {
    const { create, open, owner, read, stored } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    t.clock.advance(7 * DAY - 1);
    expect((await t.post(GUEST, open)).status).toBe(200);
    expect((await runMaintenance(t)).deletedExpiredPortals).toBe(0);
    t.clock.advance(1);
    await hidden(await t.post(GUEST, open));
    expect(await (await owner(read)).json()).toEqual({ portal: null });
    expect((await runMaintenance(t)).deletedExpiredPortals).toBe(1);
    expect(await stored()).toEqual([]);
  });

  it('allows replacement after expiry and protects the new link from a stale revoke', async () => {
    const { create, open, revoke, owner } = await scenario(t);
    const first = await owner({ ...create, days: 30 });
    expect(first.status).toBe(200);
    t.clock.advance(30 * DAY);
    const replacement = await owner({
      ...create,
      days: 90,
      locator: randomToken(),
      proof: randomToken(),
    });
    expect(await replacement.json()).toMatchObject({
      portal: { expiresAt: new Date(t.clock.now().getTime() + 90 * DAY).toISOString() },
    });
    await hidden(await owner(revoke));
    await hidden(await t.post(GUEST, open));
  });

  it('serializes competing writes instead of losing a patient reply or page update', async () => {
    const { create, open, owner, revoke } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    const competing = await Promise.all([
      t.post(GUEST, { ...open, op: 'reply', revision: 1, reply: makeTestEnvelope() }),
      owner({ ...revoke, op: 'publish', page: makeTestEnvelope() }),
    ]);
    expect(competing.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await (await t.post(GUEST, open)).json()).toMatchObject({ revision: 2 });
  });

  it('accepts only same-origin bounded JSON requests with no extra fields', async () => {
    const { create, open, headers, owner } = await scenario(t);
    const Origin = 'https://other.invalid';
    expect((await t.post(GUEST, open, { Origin })).status).toBe(403);
    expect((await t.post(OWNER, create, { ...headers, Origin })).status).toBe(403);
    expect((await t.post(GUEST, open, { 'Content-Type': 'text/plain' })).status).toBe(400);
    expect((await t.post(GUEST + '?x=1', open)).status).toBe(400);
    expect((await t.post(GUEST, { ...open, extra: 'a'.repeat(36 * 1024) })).status).toBe(413);
    expect((await owner({ ...create, extra: 'a'.repeat(72 * 1024) })).status).toBe(413);
    expect((await owner({ ...create, days: 365 })).status).toBe(400);
    expect((await owner({ ...create, proof: create.locator })).status).toBe(400);
    expect((await owner({ ...create, page: { ...create.page, extra: true } })).status).toBe(400);
    expect(
      (await owner({ ...create, page: { ...create.page, ct: 'a'.repeat(65537) } })).status,
    ).toBe(400);
    expect((await owner({ ...create, patient: 'synthetic' })).status).toBe(400);
    expect((await owner(create)).status).toBe(200);
    await hidden(await t.post(GUEST, { ...open, extra: true }));
  });

  it('lists which dossiers have an unexpired reply, without any content', async () => {
    const { userId, create, open, headers, owner, revoke } = await scenario(t);
    const replies = async (h = headers) => {
      const res = await t.get(REPLIES, h);
      expect(res.status).toBe(200);
      return PortalReplies.parse(await res.json()).replies;
    };
    expect((await owner(create)).status).toBe(200);
    expect(await replies()).toEqual([]);
    const second = randomUUID();
    await sync(t, userId, second, 0);
    const later = { ...create, recordId: second, locator: randomToken(), proof: randomToken() };
    expect((await owner({ ...later, days: 30 })).status).toBe(200);
    const reply = makeTestEnvelope();
    await t.post(GUEST, { ...open, op: 'reply', revision: 1, reply });
    const expiresAt = new Date(t.clock.now().getTime() + 7 * DAY).toISOString();
    expect(await replies()).toEqual([{ recordId: create.recordId, iv: reply.iv, expiresAt }]);
    const other = makeTestEnvelope();
    const { locator, proof } = later;
    await t.post(GUEST, { locator, proof, op: 'reply', revision: 1, reply: other });
    expect((await replies()).map((r) => r.iv).sort()).toEqual([other.iv, reply.iv].sort());
    // Publishing keeps the reply, so it must not look like a new one.
    const publish = { ...revoke, op: 'publish', revision: 2, page: makeTestEnvelope() };
    expect((await owner(publish)).status).toBe(200);
    expect((await replies()).map((r) => r.iv).sort()).toEqual([other.iv, reply.iv].sort());

    const stranger = await insertUser(t.db, { emailVerifiedAt: t.clock.now() });
    expect(await replies(await credentials(t, stranger))).toEqual([]);
    t.clock.advance(7 * DAY);
    expect((await replies()).map((r) => r.recordId)).toEqual([second]);
    await sync(t, userId, second, 2, true);
    expect(await replies()).toEqual([]);
  });

  it('shows the list of replies only to the signed-in owner', async () => {
    const { userId, headers } = await scenario(t);
    expect((await t.get(REPLIES)).status).toBe(401);
    expect((await t.get(REPLIES, { Cookie: headers.Cookie })).status).toBe(403);
    expect((await t.get(REPLIES, { ...headers, 'X-Terafolio-User': randomUUID() })).status).toBe(
      401,
    );
    expect((await t.get(REPLIES, await credentials(t, userId, 'onboarding'))).status).toBe(403);
    expect((await t.get(REPLIES + '?x=1', headers)).status).toBe(400);
    for (let i = 0; i < 59; i++) await t.get(REPLIES, headers);
    expect((await t.get(REPLIES, headers)).status).toBe(200);
    expect((await t.get(REPLIES, headers)).status).toBe(429);
  });

  it('keeps every portal request out of the server log', async () => {
    const { create, open, headers, owner } = await scenario(t);
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    try {
      await owner(create);
      await t.post(GUEST, open);
      await t.get(REPLIES, headers);
      await t.get('/api/healthz');
    } finally {
      write.mockRestore();
    }
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('/api/healthz');
  });

  it('tells the open devices of that therapist about a saved reply, and nobody else', async () => {
    const { userId, create, open, owner } = await scenario(t);
    const stranger = await insertUser(t.db, { emailVerifiedAt: t.clock.now() });
    const heard: string[] = [];
    t.events.subscribe(userId, () => heard.push('owner'));
    t.events.subscribe(stranger, () => heard.push('stranger'));
    expect((await owner(create)).status).toBe(200);
    expect((await t.post(GUEST, open)).status).toBe(200);
    const answer = { ...open, op: 'reply', revision: 1, reply: makeTestEnvelope() };
    await hidden(await t.post(GUEST, { ...answer, proof: randomToken() }));
    expect((await t.post(GUEST, { ...answer, revision: 5 })).status).toBe(409);
    expect(heard).toEqual([]);
    expect((await t.post(GUEST, answer)).status).toBe(200);
    expect(heard).toEqual(['owner']);
  });

  it('throttles by link across networks with non-identifying rate keys', async () => {
    const { create, open, owner, userId } = await scenario(t);
    expect((await owner(create)).status).toBe(200);
    for (let i = 0; i < 12; i++) {
      await hidden(
        await t.post(
          GUEST,
          { ...open, proof: randomToken() },
          { 'X-Forwarded-For': '192.0.' + i + '.1' },
        ),
      );
    }
    const denied = await t.post(GUEST, open);
    expect(denied.status).toBe(429);
    expect(denied.headers.get('Retry-After')).toBe('60');
    const keys = JSON.stringify(await t.db.select({ key: rateLimits.key }).from(rateLimits));
    for (const text of [open.locator, open.proof, '192.0.', userId, create.recordId])
      expect(keys).not.toContain(text);
    t.clock.advance(60_000);
    expect((await t.post(GUEST, open)).status).toBe(200);
  });
});
