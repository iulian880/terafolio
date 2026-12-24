import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  type BlobListEntry,
  type BlobPutResponse,
  type BlobQuotaResponse,
  MAX_DOCUMENT_BYTES,
  MAX_LOGO_BYTES,
} from '@terafolio/shared';
import { and, eq, sql } from 'drizzle-orm';
import { type Db, withUser } from '../db/client.js';
import { blobs, users } from '../db/schema.js';
import { HttpError } from '../errors.js';

export const MIN_BLOB_CIPHERTEXT_BYTES = 17;
export const MAX_BLOB_CIPHERTEXT_BYTES = MAX_DOCUMENT_BYTES + 16;
export const MAX_LOGO_CIPHERTEXT_BYTES = MAX_LOGO_BYTES + 16;
export const BLOB_IV_BYTES = 12;

export type BlobServiceOpts = {
  quotaBytes?: number;
};

export async function listBlobs(db: Db, userId: string): Promise<BlobListEntry[]> {
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .select({ id: blobs.id, size: blobs.size, createdAt: blobs.createdAt })
      .from(blobs)
      .where(eq(blobs.userId, userId))
      .orderBy(blobs.createdAt);
    return rows.map((r) => ({ id: r.id, size: r.size, createdAt: r.createdAt.toISOString() }));
  });
}

export async function putBlob(
  db: Db,
  userId: string,
  blobId: string,
  ciphertext: Buffer,
  iv: Buffer,
  opts?: BlobServiceOpts,
  maxCiphertextBytes: number = MAX_BLOB_CIPHERTEXT_BYTES,
): Promise<BlobPutResponse> {
  if (iv.length !== BLOB_IV_BYTES) {
    throw new HttpError(400, 'invalid_iv');
  }
  if (ciphertext.length > maxCiphertextBytes) {
    throw new HttpError(413, 'payload_too_large');
  }
  if (ciphertext.length < MIN_BLOB_CIPHERTEXT_BYTES) {
    throw new HttpError(400, 'invalid_input');
  }

  const quotaBytes = opts?.quotaBytes ?? ACCOUNT_BLOB_QUOTA_BYTES;

  return withUser(db, userId, async (tx) => {
    const userRows = await tx
      .select({
        emailVerifiedAt: users.emailVerifiedAt,
        storageBytes: users.storageBytes,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');

    const user = userRows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }
    if (!user.emailVerifiedAt) {
      throw new HttpError(403, 'email_unverified');
    }

    const existingRows = await tx
      .select({ size: blobs.size })
      .from(blobs)
      .where(and(eq(blobs.userId, userId), eq(blobs.id, blobId)))
      .limit(1);

    const prevSize = existingRows[0]?.size ?? 0;
    const nextUsed = Number(user.storageBytes) - prevSize + ciphertext.length;
    if (nextUsed > quotaBytes) {
      throw new HttpError(413, 'quota_exceeded');
    }

    await tx
      .insert(blobs)
      .values({
        userId,
        id: blobId,
        ciphertext,
        iv,
        size: ciphertext.length,
      })
      .onConflictDoUpdate({
        target: [blobs.userId, blobs.id],
        set: {
          ciphertext: sql`excluded.ciphertext`,
          iv: sql`excluded.iv`,
          size: sql`excluded.size`,
          createdAt: sql`now()`,
        },
      });

    await tx
      .update(users)
      .set({
        storageBytes: nextUsed,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, userId));

    return {
      id: blobId,
      size: ciphertext.length,
      usedBytes: nextUsed,
      quotaBytes,
    };
  });
}

export async function getBlob(
  db: Db,
  userId: string,
  blobId: string,
): Promise<{ ciphertext: Buffer; iv: Buffer; size: number }> {
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .select({
        ciphertext: blobs.ciphertext,
        iv: blobs.iv,
        size: blobs.size,
      })
      .from(blobs)
      .where(and(eq(blobs.userId, userId), eq(blobs.id, blobId)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new HttpError(404, 'not_found');
    }
    return row;
  });
}

export async function deleteBlob(db: Db, userId: string, blobId: string): Promise<void> {
  await withUser(db, userId, async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');

    const deleted = await tx
      .delete(blobs)
      .where(and(eq(blobs.userId, userId), eq(blobs.id, blobId)))
      .returning({ size: blobs.size });

    const removed = deleted[0];
    if (removed) {
      await tx
        .update(users)
        .set({
          storageBytes: sql`GREATEST(0, ${users.storageBytes} - ${removed.size})`,
          updatedAt: sql`now()`,
        })
        .where(eq(users.id, userId));
    }
  });
}

export async function getQuota(
  db: Db,
  userId: string,
  opts?: BlobServiceOpts,
): Promise<BlobQuotaResponse> {
  const quotaBytes = opts?.quotaBytes ?? ACCOUNT_BLOB_QUOTA_BYTES;
  const rows = await db
    .select({ storageBytes: users.storageBytes })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  if (!user) {
    throw new HttpError(401, 'unauthorized');
  }
  return {
    usedBytes: Number(user.storageBytes),
    quotaBytes,
  };
}
