import {
  b64u,
  BlobKindSchema,
  type BlobListResponse,
  type BlobPutResponse,
  type BlobQuotaResponse,
} from '@terafolio/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { type AppEnv, getSession, requireSession } from '../auth/session.js';
import { HttpError } from '../errors.js';
import { appHeader, LEGACY_BLOB_IV_HEADER } from '../legacy-names.js';
import { readLimitedBytes } from '../security/body-limit.js';
import { rateLimit } from '../security/rate-limit.js';
import {
  BLOB_IV_BYTES,
  type BlobServiceOpts,
  deleteBlob,
  getBlob,
  getQuota,
  listBlobs,
  MAX_BLOB_CIPHERTEXT_BYTES,
  MAX_LOGO_CIPHERTEXT_BYTES,
  putBlob,
} from './service.js';

const BLOBS_RATE_LIMIT = 120;
const BLOBS_RATE_WINDOW_SEC = 60;
const BLOB_PUT_RATE_LIMIT = 30;
const BLOB_PUT_RATE_WINDOW_SEC = 60;

const BlobIdSchema = z.string().uuid();

function parseBlobId(raw: string): string {
  const parsed = BlobIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, 'invalid_input');
  }
  return parsed.data;
}

function parseBlobIv(rawHeader: string | undefined): Buffer {
  if (!rawHeader || rawHeader.length === 0) {
    throw new HttpError(400, 'invalid_iv');
  }
  let decoded: Uint8Array;
  try {
    decoded = b64u.decode(rawHeader);
  } catch {
    throw new HttpError(400, 'invalid_iv');
  }
  if (decoded.length !== BLOB_IV_BYTES) {
    throw new HttpError(400, 'invalid_iv');
  }
  return Buffer.from(decoded);
}

/** `X-Terafolio-Blob-Kind` is optional (older clients): missing means `document`. */
function parseBlobKind(rawHeader: string | undefined): 'logo' | 'document' {
  if (rawHeader === undefined || rawHeader === '') return 'document';
  const parsed = BlobKindSchema.safeParse(rawHeader);
  if (!parsed.success) {
    throw new HttpError(400, 'invalid_input');
  }
  return parsed.data;
}

async function enforceBlobRateLimit(
  deps: AppDeps,
  userId: string,
  key = `blobs:${userId}`,
  limit = BLOBS_RATE_LIMIT,
  windowSec = BLOBS_RATE_WINDOW_SEC,
): Promise<void> {
  const rl = await rateLimit(deps.db, key, limit, windowSec, deps.clock.now());
  if (!rl.ok) {
    throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
  }
}

export function createBlobRoutes(deps: AppDeps, opts?: BlobServiceOpts): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/quota', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    await enforceBlobRateLimit(deps, session.userId);

    const quota: BlobQuotaResponse = await getQuota(deps.db, session.userId, opts);
    c.header('Cache-Control', 'no-store');
    return c.json(quota, 200);
  });

  router.get('/', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    await enforceBlobRateLimit(deps, session.userId);

    const list: BlobListResponse = { blobs: await listBlobs(deps.db, session.userId) };
    c.header('Cache-Control', 'no-store');
    return c.json(list, 200);
  });

  router.put('/:id', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    await enforceBlobRateLimit(deps, session.userId);
    await enforceBlobRateLimit(
      deps,
      session.userId,
      `blob-put:${session.userId}`,
      BLOB_PUT_RATE_LIMIT,
      BLOB_PUT_RATE_WINDOW_SEC,
    );

    const blobId = parseBlobId(c.req.param('id'));
    const iv = parseBlobIv(appHeader(c, 'Blob-IV'));
    const kind = parseBlobKind(appHeader(c, 'Blob-Kind'));
    const maxBytes = kind === 'logo' ? MAX_LOGO_CIPHERTEXT_BYTES : MAX_BLOB_CIPHERTEXT_BYTES;
    const ciphertext = await readLimitedBytes(c.req.raw, maxBytes);

    const result: BlobPutResponse = await putBlob(
      deps.db,
      session.userId,
      blobId,
      ciphertext,
      iv,
      opts,
      maxBytes,
    );
    c.header('Cache-Control', 'no-store');
    return c.json(result, 200);
  });

  router.get('/:id', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    await enforceBlobRateLimit(deps, session.userId);

    const blobId = parseBlobId(c.req.param('id'));
    const blob = await getBlob(deps.db, session.userId, blobId);

    return new Response(new Uint8Array(blob.ciphertext), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(blob.size),
        'X-Terafolio-Blob-IV': b64u.encode(blob.iv),
        [LEGACY_BLOB_IV_HEADER]: b64u.encode(blob.iv),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  router.delete('/:id', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    await enforceBlobRateLimit(deps, session.userId);

    const blobId = parseBlobId(c.req.param('id'));
    await deleteBlob(deps.db, session.userId, blobId);
    return c.body(null, 204);
  });

  return router;
}

export const blobRoutes = createBlobRoutes;
