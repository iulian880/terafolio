import type { CounterName } from '@dc/shared';
import { and, eq, sql } from 'drizzle-orm';
import { type Db, withUser } from '../db/client.js';
import { counters } from '../db/schema.js';

export async function nextCounter(db: Db, userId: string, name: CounterName): Promise<number> {
  return withUser(db, userId, async (tx) => {
    const rows = await tx
      .insert(counters)
      .values({
        userId,
        name,
        value: 1,
      })
      .onConflictDoUpdate({
        target: [counters.userId, counters.name],
        set: {
          value: sql`${counters.value} + 1`,
        },
      })
      .returning({ value: counters.value });

    const row = rows[0];
    if (!row) {
      throw new Error('Interogarea counters nu a returnat niciun rând');
    }
    return row.value;
  });
}

export async function releaseProtocolCounter(
  db: Db,
  userId: string,
  value: number,
): Promise<{ released: boolean; value: number }> {
  return withUser(db, userId, async (tx) => {
    const updated = await tx
      .update(counters)
      .set({
        value: sql`${counters.value} - 1`,
      })
      .where(
        and(eq(counters.userId, userId), eq(counters.name, 'protocol'), eq(counters.value, value)),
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
