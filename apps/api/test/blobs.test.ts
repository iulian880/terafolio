import { randomBytes, randomUUID } from 'node:crypto';
import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  ApiErrorSchema,
  b64u,
  BlobPutResponse,
  BlobListResponse,
  BlobQuotaResponse,
  MAX_DOCUMENT_BYTES,
  MAX_LOGO_BYTES,
} from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { createDb, withUser } from '../src/db/client.js';
import { blobs, rateLimits, users } from '../src/db/schema.js';
import { insertUser, requireEnv, truncateAll } from './helpers/db.js';
import { onboardFull, registerAndVerify } from './helpers/fixtures.js';
import { createTestApp, type TestApp, type TestAppOverrides } from './helpers/test-app.js';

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

describe('Blobs API & Postgres RLS', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(overrides?: TestAppOverrides): Promise<TestApp> {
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

  it('PUT + GET + DELETE roundtrip cu headere de securitate și IV exact', async () => {
    const t = await makeApp();
    await onboardFull(t, 'blobs-roundtrip@exemplu.ro');

    const blobId = randomUUID();
    const iv = randomBytes(12);
    const ivB64u = b64u.encode(iv);
    const ciphertext = randomBytes(256);

    const putRes = await t.put(`/api/blobs/${blobId}`, ciphertext, {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': ivB64u,
    });
    expect(putRes.status).toBe(200);
    expect(putRes.headers.get('cache-control')).toBe('no-store');
    expect(BlobPutResponse.parse(await putRes.json())).toEqual({
      id: blobId,
      size: ciphertext.length,
      usedBytes: ciphertext.length,
      quotaBytes: ACCOUNT_BLOB_QUOTA_BYTES,
    });

    const getRes = await t.get(`/api/blobs/${blobId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toBe('application/octet-stream');
    expect(getRes.headers.get('x-terafolio-blob-iv')).toBe(ivB64u);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
    const downloaded = Buffer.from(await getRes.arrayBuffer());
    expect(downloaded.equals(ciphertext)).toBe(true);

    const delRes = await t.delete(`/api/blobs/${blobId}`);
    expect(delRes.status).toBe(204);

    // Idempotent DELETE pe blob deja șters → 204
    const delAgain = await t.delete(`/api/blobs/${blobId}`);
    expect(delAgain.status).toBe(204);

    // GET după DELETE → 404 not_found
    const getAfterDel = await t.get(`/api/blobs/${blobId}`);
    expect(getAfterDel.status).toBe(404);
    expect(ApiErrorSchema.parse(await getAfterDel.json())).toEqual({ error: 'not_found' });
  });

  it('izolare strictă RLS între 2 conturi (direct în DB cu terafolio_app și prin HTTP API)', async () => {
    const appUrl = requireEnv('TEST_DATABASE_URL');
    const adminUrl = requireEnv('TEST_ADMIN_URL');
    await truncateAll(adminUrl);

    const appConn = createDb(appUrl);
    const adminConn = createDb(adminUrl);

    try {
      // Verifică ENABLE + FORCE ROW LEVEL SECURITY pe tabela blobs
      const rlsRes = await adminConn.pool.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        "select relname, relrowsecurity, relforcerowsecurity from pg_class where relname = 'blobs'",
      );
      expect(rlsRes.rows).toEqual([
        { relname: 'blobs', relrowsecurity: true, relforcerowsecurity: true },
      ]);

      const userA = await insertUser(adminConn.db);
      const userB = await insertUser(adminConn.db);
      const blobId = randomUUID();
      const ct = randomBytes(64);
      const iv = randomBytes(12);

      await withUser(appConn.db, userA, (tx) =>
        tx.insert(blobs).values({
          userId: userA,
          id: blobId,
          ciphertext: ct,
          iv,
          size: ct.length,
        }),
      );

      // User A vede propriul rând, user B vede 0 rânduri, fără withUser întoarce 0 rânduri
      const rowsA = await withUser(appConn.db, userA, (tx) => tx.select().from(blobs));
      expect(rowsA).toHaveLength(1);
      expect(rowsA[0]?.id).toBe(blobId);
      expect(await withUser(appConn.db, userB, (tx) => tx.select().from(blobs))).toEqual([]);
      expect(await appConn.db.select().from(blobs)).toEqual([]);

      // WITH CHECK respinge inserarea cu user_id străin
      await expectPgError(
        withUser(appConn.db, userA, (tx) =>
          tx.insert(blobs).values({
            userId: userB,
            id: randomUUID(),
            ciphertext: ct,
            iv,
            size: ct.length,
          }),
        ),
        { code: '42501', message: /row-level security/ },
      );
    } finally {
      await appConn.pool.end();
      await adminConn.pool.end();
    }

    // Izolare prin HTTP API: B nu poate citi, șterge sau suprascrie blob-ul lui A
    const tA = await makeApp();
    const tB = tA.withJar();
    await onboardFull(tA, 'blobs-iso-a@exemplu.ro');
    await onboardFull(tB, 'blobs-iso-b@exemplu.ro');

    const sharedId = randomUUID();
    const ivA = b64u.encode(randomBytes(12));
    const ctA = randomBytes(128);
    const putA = await tA.put(`/api/blobs/${sharedId}`, ctA, {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': ivA,
    });
    expect(putA.status).toBe(200);

    // B primește 404 la GET
    const getB = await tB.get(`/api/blobs/${sharedId}`);
    expect(getB.status).toBe(404);
    expect(ApiErrorSchema.parse(await getB.json())).toEqual({ error: 'not_found' });

    // DELETE de către B nu șterge blob-ul lui A
    const delB = await tB.delete(`/api/blobs/${sharedId}`);
    expect(delB.status).toBe(204);

    // PUT de către B cu același UUID creează propriul blob izolat și nu afectează blob-ul lui A
    const ivB = b64u.encode(randomBytes(12));
    const ctB = randomBytes(64);
    const putB = await tB.put(`/api/blobs/${sharedId}`, ctB, {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': ivB,
    });
    expect(putB.status).toBe(200);

    // A își citește în continuare propriul blob intact
    const getA = await tA.get(`/api/blobs/${sharedId}`);
    expect(getA.status).toBe(200);
    expect(getA.headers.get('x-terafolio-blob-iv')).toBe(ivA);
    expect(Buffer.from(await getA.arrayBuffer()).equals(ctA)).toBe(true);
  });

  it('cont neverificat (emailVerifiedAt === null) primește 403 email_unverified la PUT', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'blobs-unverified@exemplu.ro');

    await t.db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, body.userId));

    const res = await t.put(`/api/blobs/${randomUUID()}`, randomBytes(64), {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
    });
    expect(res.status).toBe(403);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'email_unverified' });
  });

  it('validări input: invalid UUID → 400, invalid IV → 400 invalid_iv, ciphertext < 17 bytes → 400', async () => {
    const t = await makeApp();
    await onboardFull(t, 'blobs-invalid@exemplu.ro');

    const validIv = b64u.encode(randomBytes(12));
    const validCt = randomBytes(64);

    // Invalid UUID pe PUT / GET / DELETE
    const putBadId = await t.put('/api/blobs/not-a-uuid', validCt, {
      'X-Terafolio-Blob-IV': validIv,
    });
    expect(putBadId.status).toBe(400);
    expect(ApiErrorSchema.parse(await putBadId.json())).toEqual({ error: 'invalid_input' });

    const getBadId = await t.get('/api/blobs/not-a-uuid');
    expect(getBadId.status).toBe(400);
    expect(ApiErrorSchema.parse(await getBadId.json())).toEqual({ error: 'invalid_input' });

    const delBadId = await t.delete('/api/blobs/not-a-uuid');
    expect(delBadId.status).toBe(400);
    expect(ApiErrorSchema.parse(await delBadId.json())).toEqual({ error: 'invalid_input' });

    // IV lipsă / invalid base64url / lungime greșită
    const blobId = randomUUID();
    const putNoIv = await t.put(`/api/blobs/${blobId}`, validCt);
    expect(putNoIv.status).toBe(400);
    expect(ApiErrorSchema.parse(await putNoIv.json())).toEqual({ error: 'invalid_iv' });

    const putBadB64 = await t.put(`/api/blobs/${blobId}`, validCt, {
      'X-Terafolio-Blob-IV': 'not+valid/base64==',
    });
    expect(putBadB64.status).toBe(400);
    expect(ApiErrorSchema.parse(await putBadB64.json())).toEqual({ error: 'invalid_iv' });

    const putShortIv = await t.put(`/api/blobs/${blobId}`, validCt, {
      'X-Terafolio-Blob-IV': b64u.encode(randomBytes(8)),
    });
    expect(putShortIv.status).toBe(400);
    expect(ApiErrorSchema.parse(await putShortIv.json())).toEqual({ error: 'invalid_iv' });

    // Ciphertext prea mic (< 17 bytes: 1 byte plaintext + 16 bytes AES-GCM tag)
    const putTiny = await t.put(`/api/blobs/${blobId}`, randomBytes(16), {
      'X-Terafolio-Blob-IV': validIv,
    });
    expect(putTiny.status).toBe(400);
    expect(ApiErrorSchema.parse(await putTiny.json())).toEqual({ error: 'invalid_input' });
  });

  it('fișier > MAX_DOCUMENT_BYTES + 16 → 413 payload_too_large (header și stream real)', async () => {
    const t = await makeApp();
    await onboardFull(t, 'blobs-toolarge@exemplu.ro');

    const maxBytes = MAX_DOCUMENT_BYTES + 16;
    const iv = b64u.encode(randomBytes(12));

    // Content-Length declarat peste limită
    const resDeclared = await t.put(`/api/blobs/${randomUUID()}`, randomBytes(32), {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(maxBytes + 1),
      'X-Terafolio-Blob-IV': iv,
    });
    expect(resDeclared.status).toBe(413);
    expect(ApiErrorSchema.parse(await resDeclared.json())).toEqual({ error: 'payload_too_large' });

    // Corp real de dimensiune MAX_DOCUMENT_BYTES + 17 (streaming)
    const oversized = Buffer.alloc(maxBytes + 1, 0xaa);
    const resStream = await t.put(`/api/blobs/${randomUUID()}`, oversized, {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': iv,
    });
    expect(resStream.status).toBe(413);
    expect(ApiErrorSchema.parse(await resStream.json())).toEqual({ error: 'payload_too_large' });
  });

  it('cotă atomică: depășire → 413 quota_exceeded, re-upload calculează delta, DELETE eliberează și GET /quota reflectă exact', async () => {
    const t = await makeApp({ blobQuotaBytes: 1024 });
    await onboardFull(t, 'blobs-quota@exemplu.ro');

    const checkQuota = async (expectedUsed: number) => {
      const res = await t.get('/api/blobs/quota');
      expect(res.status).toBe(200);
      expect(BlobQuotaResponse.parse(await res.json())).toEqual({
        usedBytes: expectedUsed,
        quotaBytes: 1024,
      });
    };

    await checkQuota(0);

    const id1 = randomUUID();
    const id2 = randomUUID();
    const iv = b64u.encode(randomBytes(12));

    // Upload 600 bytes → 200 (usedBytes = 600)
    const r1 = await t.put(`/api/blobs/${id1}`, randomBytes(600), { 'X-Terafolio-Blob-IV': iv });
    expect(r1.status).toBe(200);
    expect(BlobPutResponse.parse(await r1.json())).toEqual({
      id: id1,
      size: 600,
      usedBytes: 600,
      quotaBytes: 1024,
    });
    await checkQuota(600);

    // Upload al doilea blob 500 bytes (600 + 500 = 1100 > 1024) → 413 quota_exceeded
    const rExceed = await t.put(`/api/blobs/${id2}`, randomBytes(500), {
      'X-Terafolio-Blob-IV': iv,
    });
    expect(rExceed.status).toBe(413);
    expect(ApiErrorSchema.parse(await rExceed.json())).toEqual({ error: 'quota_exceeded' });
    await checkQuota(600);

    // Re-upload pe același id1 cu 800 bytes (delta = +200 → 800 ≤ 1024) → 200
    const rGrow = await t.put(`/api/blobs/${id1}`, randomBytes(800), { 'X-Terafolio-Blob-IV': iv });
    expect(rGrow.status).toBe(200);
    expect(BlobPutResponse.parse(await rGrow.json()).usedBytes).toBe(800);
    await checkQuota(800);

    // Re-upload pe același id1 cu 400 bytes (delta = -400 → 400) → 200
    const rShrink = await t.put(`/api/blobs/${id1}`, randomBytes(400), {
      'X-Terafolio-Blob-IV': iv,
    });
    expect(rShrink.status).toBe(200);
    expect(BlobPutResponse.parse(await rShrink.json()).usedBytes).toBe(400);
    await checkQuota(400);

    // Upload id2 cu 500 bytes (400 + 500 = 900 ≤ 1024) → 200
    const r2 = await t.put(`/api/blobs/${id2}`, randomBytes(500), { 'X-Terafolio-Blob-IV': iv });
    expect(r2.status).toBe(200);
    expect(BlobPutResponse.parse(await r2.json()).usedBytes).toBe(900);
    await checkQuota(900);

    // DELETE id1 → eliberează 400 bytes (usedBytes = 500); al doilea DELETE este idempotent
    expect((await t.delete(`/api/blobs/${id1}`)).status).toBe(204);
    expect((await t.delete(`/api/blobs/${id1}`)).status).toBe(204);
    await checkQuota(500);

    // Acum un nou upload de 500 bytes (500 + 500 = 1000 ≤ 1024) reușește
    const id3 = randomUUID();
    const r3 = await t.put(`/api/blobs/${id3}`, randomBytes(500), { 'X-Terafolio-Blob-IV': iv });
    expect(r3.status).toBe(200);
    expect(BlobPutResponse.parse(await r3.json()).usedBytes).toBe(1000);
    await checkQuota(1000);
  });

  it('autentificare, sesiune onboarding și rate limit (401, 403, 429)', async () => {
    const t = await makeApp();
    const unauth = t.withJar();

    expect((await unauth.get('/api/blobs/quota')).status).toBe(401);
    expect(
      (
        await unauth.put(`/api/blobs/${randomUUID()}`, randomBytes(64), {
          'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
        })
      ).status,
    ).toBe(401);

    await registerAndVerify(t, 'blobs-onboarding@exemplu.ro');
    const onboardQuota = await t.get('/api/blobs/quota');
    expect(onboardQuota.status).toBe(403);
    expect(ApiErrorSchema.parse(await onboardQuota.json())).toEqual({
      error: 'onboarding_required',
    });

    const tFull = t.withJar();
    const { body } = await onboardFull(tFull, 'blobs-rl@exemplu.ro');
    await tFull.db.insert(rateLimits).values({
      key: `blobs:${body.userId}`,
      windowStart: tFull.clock.now(),
      count: 120,
    });

    const limited = await tFull.get('/api/blobs/quota');
    expect(limited.status).toBe(429);
    const err = ApiErrorSchema.parse(await limited.json());
    expect(err.error).toBe('rate_limited');
    expect(err.retryAfterSec).toBeGreaterThan(0);
    expect(limited.headers.get('retry-after')).toBe(String(err.retryAfterSec));
  });

  it('PUT has its own 30/min per-account limit, separate from reads', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'blobs-put-rl@exemplu.ro');
    await t.db.insert(rateLimits).values({
      key: `blob-put:${body.userId}`,
      windowStart: t.clock.now(),
      count: 30,
    });
    const put = await t.put(`/api/blobs/${randomUUID()}`, randomBytes(64), {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
    });
    expect(put.status).toBe(429);
    expect(ApiErrorSchema.parse(await put.json()).error).toBe('rate_limited');
    expect((await t.get('/api/blobs/quota')).status).toBe(200);
  });

  it('X-Terafolio-Blob-Kind: logo caps the ciphertext at MAX_LOGO_BYTES + 16; unknown kind is 400', async () => {
    const t = await makeApp();
    await onboardFull(t, 'blobs-logo@exemplu.ro');
    const headers = (kind: string) => ({
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
      'X-Terafolio-Blob-Kind': kind,
    });
    const tooBig = await t.put(
      `/api/blobs/${randomUUID()}`,
      randomBytes(MAX_LOGO_BYTES + 17),
      headers('logo'),
    );
    expect(tooBig.status).toBe(413);
    expect(ApiErrorSchema.parse(await tooBig.json()).error).toBe('payload_too_large');

    const exact = await t.put(
      `/api/blobs/${randomUUID()}`,
      randomBytes(MAX_LOGO_BYTES + 16),
      headers('logo'),
    );
    expect(exact.status).toBe(200);

    const doc = await t.put(
      `/api/blobs/${randomUUID()}`,
      randomBytes(MAX_LOGO_BYTES + 17),
      headers('document'),
    );
    expect(doc.status).toBe(200);

    const bad = await t.put(`/api/blobs/${randomUUID()}`, randomBytes(64), headers('avatar'));
    expect(bad.status).toBe(400);
  });

  it("GET /api/blobs lists only the caller's blob ids, sizes and creation times", async () => {
    const t = await makeApp();
    await onboardFull(t, 'blobs-list-a@exemplu.ro');
    const other = t.withJar();
    await onboardFull(other, 'blobs-list-b@exemplu.ro');
    const mine = randomUUID();
    const theirs = randomUUID();
    const hdr = {
      'Content-Type': 'application/octet-stream',
      'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
    };
    expect((await t.put(`/api/blobs/${mine}`, randomBytes(100), hdr)).status).toBe(200);
    expect((await other.put(`/api/blobs/${theirs}`, randomBytes(50), hdr)).status).toBe(200);

    const res = await t.get('/api/blobs');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const list = BlobListResponse.parse(await res.json());
    expect(list.blobs).toHaveLength(1);
    expect(list.blobs[0]).toMatchObject({ id: mine, size: 100 });
    expect(Date.parse(list.blobs[0]?.createdAt ?? '')).not.toBeNaN();
  });
});
