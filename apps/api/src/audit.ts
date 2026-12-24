import { randomUUID } from 'node:crypto';
import type { AuditEventType } from '@terafolio/shared';
import { type Db, withUser } from './db/client.js';
import { auditEvents } from './db/schema.js';
import { ipTrunc } from './security/server-crypto.js';

export type AuditType = AuditEventType;

export type AuditMeta = {
  ip: string;
  ua: string;
};

export async function audit(
  db: Db,
  userId: string,
  type: AuditType,
  meta: AuditMeta,
  now: Date,
): Promise<void> {
  await withUser(db, userId, async (tx) => {
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      userId,
      type,
      createdAt: now,
      ipTrunc: ipTrunc(meta.ip),
      userAgent: meta.ua.slice(0, 256),
    });
  });
}
