import {
  AUDIT_EVENT_TYPES,
  AUDIT_LIST_LIMIT,
  type AuditEventType,
  type AuditListResponse,
} from '@terafolio/shared';
import { desc, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { withUser } from '../db/client.js';
import { auditEvents } from '../db/schema.js';
import { type AppEnv, getSession } from '../auth/session.js';

const KNOWN = new Set<string>(AUDIT_EVENT_TYPES);

export function handleAuditList(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const rows = await withUser(deps.db, session.userId, (tx) =>
      tx
        .select({
          type: auditEvents.type,
          createdAt: auditEvents.createdAt,
          ipTrunc: auditEvents.ipTrunc,
          userAgent: auditEvents.userAgent,
        })
        .from(auditEvents)
        .where(eq(auditEvents.userId, session.userId))
        .orderBy(desc(auditEvents.createdAt))
        .limit(AUDIT_LIST_LIMIT),
    );

    const body: AuditListResponse = {
      events: rows
        .filter((row) => KNOWN.has(row.type))
        .map((row) => ({
          type: row.type as AuditEventType,
          createdAt: row.createdAt.toISOString(),
          ipTrunc: row.ipTrunc,
          userAgent: row.userAgent.slice(0, 256),
        })),
    };
    return c.json(body, 200);
  };
}
