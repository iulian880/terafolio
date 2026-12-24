import { randomUUID } from 'node:crypto';
import type { CounterName, CounterNextResponse } from '@terafolio/shared';
import { and, eq, sql } from 'drizzle-orm';
import { type Db, withUser } from '../db/client.js';
import { counters } from '../db/schema.js';

export async function nextCounter(
  db: Db,
  userId: string,
  name: CounterName,
): Promise<CounterNextResponse> {
  const allocationId = name === 'protocol' ? randomUUID() : null;
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .insert(counters)
      .values({
        userId,
        name,
        value: 1,
        allocationId,
      })
      .onConflictDoUpdate({
        target: [counters.userId, counters.name],
        set: {
          allocationId,
          value: sql`${counters.value} + 1`,
        },
      })
      .returning({ value: counters.value });

    const row = rows[0];
    if (!row) {
      throw new Error('Interogarea counters nu a returnat niciun rând');
    }
    return allocationId ? { value: row.value, allocationId } : row;
  });
}

export async function releaseProtocolCounter(
  db: Db,
  userId: string,
  value: number,
  allocationId: string,
): Promise<{ released: boolean; value: number }> {
  return withUser(db, userId, async (tx) => {
    const updated = await tx
      .update(counters)
      .set({
        allocationId: null,
        value: sql`${counters.value} - 1`,
      })
      .where(
        and(
          eq(counters.userId, userId),
          eq(counters.name, 'protocol'),
          eq(counters.value, value),
          eq(counters.allocationId, allocationId),
        ),
      )
      .returning({ value: counters.value });

    const updatedRow = updated[0];
    if (updatedRow) {
      return { released: true, value: updatedRow.value };
    }

    const currentRows = await tx
      .select({ value: counters.value })
      .from(counters)
      .where(and(eq(counters.userId, userId), eq(counters.name, 'protocol')))
      .limit(1);

    return { released: false, value: currentRows[0]?.value ?? 0 };
  });
}

/**
 * Raises a counter to at least `atLeast` and never lowers it. A raise also drops the pending
 * protocol grant, so an older release cannot pull the counter back under restored numbers.
 */
export async function ensureCounter(
  db: Db,
  userId: string,
  name: CounterName,
  atLeast: number,
): Promise<{ value: number }> {
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .insert(counters)
      .values({ userId, name, value: atLeast, allocationId: null })
      .onConflictDoUpdate({
        target: [counters.userId, counters.name],
        set: {
          allocationId: sql`CASE WHEN ${counters.value} < ${atLeast} THEN NULL ELSE ${counters.allocationId} END`,
          value: sql`GREATEST(${counters.value}, ${atLeast})`,
        },
      })
      .returning({ value: counters.value });
    const row = rows[0];
    if (!row) throw new Error('Interogarea counters nu a returnat niciun rând');
    return { value: row.value };
  });
}
