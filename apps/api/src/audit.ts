import { randomUUID } from 'node:crypto';
import { type Db, withUser } from './db/client.js';
import { auditEvents } from './db/schema.js';
import { ipTrunc } from './security/server-crypto.js';

export type AuditType =
  | 'login'
  | 'login_esuat'
  | 'parola_schimbata'
  | 'recuperare'
  | '2fa_configurat'
  | 'coduri_rezerva_regenerate'
  | '2fa_pierdut_cerere'
  | '2fa_pierdut_anulat'
  | '2fa_resetat'
  | 'cod_recuperare_regenerat'
  | 'resetare_dispozitiv'
  | 'sesiune_revocata';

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
