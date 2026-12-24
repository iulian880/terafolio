import {
  REGISTERED_PAGE_SIZE,
  type RegisteredAccounts,
  type RegisteredQuery,
} from '@terafolio/shared';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { sessions, siteTotals, users } from '../db/schema.js';

/** Account metadata only. Never read navigation, audit events or clinical records. */
export function listRegisteredAccounts(
  db: Db,
  input: RegisteredQuery,
): Promise<RegisteredAccounts> {
  // Match literal substrings, including addresses with "_" or "%".
  const filter = input.query ? sql`strpos(lower(${users.email}), ${input.query}) > 0` : undefined;
  const lastSeenAt = sql`greatest(${users.lastSessionAt}, max(${sessions.lastSeenAt}))`.mapWith(
    sessions.lastSeenAt,
  );
  const order = {
    created: [desc(users.createdAt), asc(users.email)],
    active: [sql`${lastSeenAt} desc nulls last`, asc(users.email)],
    email: [asc(users.email)],
    logins: [desc(users.loginCount), asc(users.email)],
    duration: [desc(users.visibleMs), asc(users.email)],
  }[input.sort];

  return db.transaction(
    async (tx) => {
      const [result] = await tx.select({ total: count() }).from(users).where(filter);
      const total = result?.total ?? 0;
      const [started] = await tx
        .select({ day: siteTotals.day })
        .from(siteTotals)
        .where(eq(siteTotals.metric, 'app_time_started'))
        .orderBy(asc(siteTotals.day))
        .limit(1);
      const page = Math.min(input.page, Math.max(1, Math.ceil(total / REGISTERED_PAGE_SIZE)));
      const rows = await tx
        .select({
          email: users.email,
          createdAt: users.createdAt,
          lastSeenAt,
          emailVerified: sql<boolean>`${users.emailVerifiedAt} is not null`,
          loginCount: users.loginCount,
          visibleMs: users.visibleMs,
        })
        .from(users)
        .leftJoin(sessions, and(eq(users.id, sessions.userId), eq(sessions.stage, 'full')))
        .where(filter)
        .groupBy(users.id)
        .orderBy(...order)
        .limit(REGISTERED_PAGE_SIZE)
        .offset((page - 1) * REGISTERED_PAGE_SIZE);
      return {
        page,
        total,
        timingSince: started?.day ?? null,
        accounts: rows.map((row) => ({
          email: row.email,
          createdAt: row.createdAt.toISOString(),
          lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
          emailVerified: row.emailVerified,
          loginCount: row.loginCount,
          visibleSeconds: Math.floor(row.visibleMs / 1000),
        })),
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
