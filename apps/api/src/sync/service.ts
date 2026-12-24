import type { Change, PullResponse, PushResponse, PushResult } from '@terafolio/shared';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { SyncEventsLike } from '../app.js';
import { type Db, withUser } from '../db/client.js';
import { records, users } from '../db/schema.js';
import { HttpError } from '../errors.js';

export async function pushChanges(
  db: Db,
  events: SyncEventsLike,
  userId: string,
  changes: Change[],
  now: Date,
): Promise<PushResponse> {
  const txResult = await withUser(db, userId, async (tx) => {
    const userRows = await tx
      .select({
        lastSeq: users.lastSeq,
        storageBytes: users.storageBytes,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');

    const userRow = userRows[0];
    if (!userRow) {
      throw new HttpError(401, 'unauthorized');
    }

    let currentLastSeq = userRow.lastSeq;
    let storageDelta = 0;
    let anyWritten = false;
    const results: PushResult[] = [];

    for (const change of changes) {
      const existingRows = await tx
        .select({
          seq: records.seq,
          envelope: records.envelope,
          deleted: records.deleted,
          size: records.size,
        })
        .from(records)
        .where(and(eq(records.userId, userId), eq(records.id, change.id)))
        .limit(1);

      const row = existingRows[0];
      const nextEnvelope = change.deleted ? null : change.envelope;
      const newSize = nextEnvelope ? nextEnvelope.ct.length : 0;

      if (!row) {
        if (change.baseSeq === 0) {
          currentLastSeq += 1;
          await tx.insert(records).values({
            userId,
            id: change.id,
            seq: currentLastSeq,
            envelope: nextEnvelope,
            deleted: change.deleted,
            size: newSize,
            updatedAt: now,
          });
          storageDelta += newSize;
          anyWritten = true;
          results.push({ id: change.id, status: 'ok', seq: currentLastSeq });
        } else {
          results.push({
            id: change.id,
            status: 'conflict',
            current: { seq: 0, envelope: null, deleted: true },
          });
        }
      } else if (row.seq === change.baseSeq) {
        currentLastSeq += 1;
        await tx
          .update(records)
          .set({
            seq: currentLastSeq,
            envelope: nextEnvelope,
            deleted: change.deleted,
            size: newSize,
            updatedAt: now,
          })
          .where(and(eq(records.userId, userId), eq(records.id, change.id)));
        storageDelta += newSize - row.size;
        anyWritten = true;
        results.push({ id: change.id, status: 'ok', seq: currentLastSeq });
      } else {
        results.push({
          id: change.id,
          status: 'conflict',
          current: {
            seq: row.seq,
            envelope: row.envelope,
            deleted: row.deleted,
          },
        });
      }
    }

    if (anyWritten) {
      await tx
        .update(users)
        .set({
          lastSeq: currentLastSeq,
          storageBytes: sql`GREATEST(0, ${users.storageBytes} + ${storageDelta})`,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
    }

    return { results, anyWritten, finalLastSeq: currentLastSeq };
  });

  if (txResult.anyWritten) {
    events.publish(userId, txResult.finalLastSeq);
  }

  return { results: txResult.results };
}

export async function pullChanges(
  db: Db,
  userId: string,
  since: number,
  limit: number,
): Promise<PullResponse> {
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .select({
        id: records.id,
        seq: records.seq,
        envelope: records.envelope,
        deleted: records.deleted,
      })
      .from(records)
      .where(and(eq(records.userId, userId), gt(records.seq, since)))
      .orderBy(asc(records.seq))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const lastRecord = page[page.length - 1];
    const lastSeq = lastRecord ? lastRecord.seq : since;

    return {
      records: page,
      lastSeq,
      hasMore,
    };
  });
}

export async function getUserLastSeq(db: Db, userId: string): Promise<number> {
  const rows = await db
    .select({ lastSeq: users.lastSeq })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return rows[0]?.lastSeq ?? 0;
}
