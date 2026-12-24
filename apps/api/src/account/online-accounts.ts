import type { OnlineAccounts } from '@terafolio/shared';
import { and, asc, count, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { AppDeps } from '../app.js';
import { sessions, users } from '../db/schema.js';

// Only current, authenticated sync connections qualify. No join to navigation,
// no history of the directory, and no session identifiers in the response.
export async function listOnlineAccounts(deps: AppDeps): Promise<OnlineAccounts> {
  const ids = deps.events?.connectedSessionIds().map((id) => Buffer.from(id, 'hex')) ?? [];
  if (!ids.length) return { accounts: [] };
  const now = deps.clock.now();
  const accounts = await deps.db
    .select({ email: users.email, sessions: count() })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        inArray(sessions.id, ids),
        eq(sessions.stage, 'full'),
        isNull(sessions.revokedAt),
        gt(sessions.idleExpiresAt, now),
        gt(sessions.absoluteExpiresAt, now),
        isNull(users.disabledAt),
        isNotNull(users.emailVerifiedAt),
      ),
    )
    .groupBy(users.email)
    .orderBy(asc(users.email));
  return { accounts };
}
