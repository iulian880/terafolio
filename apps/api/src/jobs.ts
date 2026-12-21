import { and, eq, isNull, lt, lte, sql } from 'drizzle-orm';
import { localDay } from './analytics.js';
import type { AppDeps } from './app.js';
import { audit } from './audit.js';
import { revokeSessions } from './auth/session.js';
import { withUser } from './db/client.js';
import {
  auditEvents,
  emailCodes,
  portals,
  rateLimits,
  totpBackupCodes,
  totpResetRequests,
  users,
  deletedSessions as sessionTombstones,
} from './db/schema.js';
import { extractSqlState, log } from './log.js';
import type { MailMessage } from './mail/mailer.js';
import { tplTotpLostReminder, tplTotpResetDone } from './mail/templates.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const UNVERIFIED_RETENTION_MS = 7 * DAY_MS;
const EXPIRED_GRACE_MS = 1 * DAY_MS;
const AUDIT_RETENTION_MS = 90 * DAY_MS;
const REMINDER_3_MS = 3 * DAY_MS;
const REMINDER_6_MS = 6 * DAY_MS;

export type MaintenanceReport = {
  deletedUnverifiedUsers: number;
  deletedExpiredCodes: number;
  deletedExpiredSessions: number;
  deletedExpiredRateLimits: number;
  deletedOldAuditEvents: number;
  deletedExpiredPortals: number;
  remindersSent: number;
  totpResetsCompleted: number;
};

async function sendMaintenanceMail(deps: AppDeps, message: MailMessage): Promise<boolean> {
  try {
    await deps.mailer.send(message);
    return true;
  } catch (err: unknown) {
    const errorName = err instanceof Error ? err.name : typeof err;
    const sqlState = extractSqlState(err);
    log('maintenance_mail_error', {
      tag: message.tag,
      errorName,
      ...(sqlState ? { sqlState } : {}),
    });
    return false;
  }
}

export async function runMaintenance(deps: AppDeps): Promise<MaintenanceReport> {
  const now = deps.clock.now();
  const nowMs = now.getTime();
  const unverifiedCutoff = new Date(nowMs - UNVERIFIED_RETENTION_MS);
  const oneDayAgo = new Date(nowMs - EXPIRED_GRACE_MS);
  const auditCutoff = new Date(nowMs - AUDIT_RETENTION_MS);

  // 1. Șterge conturile neverificate mai vechi de 7 zile.
  const deletedUsers = await deps.db
    .delete(users)
    .where(and(isNull(users.emailVerifiedAt), lt(users.createdAt, unverifiedCutoff)))
    .returning({ id: users.id });
  const deletedUnverifiedUsers = deletedUsers.length;

  // 2. Șterge codurile email expirate (> 1 zi) și sesiunile expirate sau revocate (> 1 zi).
  const deletedCodes = await deps.db
    .delete(emailCodes)
    .where(lt(emailCodes.expiresAt, oneDayAgo))
    .returning({ id: emailCodes.id });
  const deletedExpiredCodes = deletedCodes.length;

  // Keep only the most recent authenticated contact on the account. Purge session data
  // on the same schedule, atomically, even when an older device expires later.
  const removed = await deps.db.execute<{ total: number }>(sql`
    with expired as (
      delete from sessions
      where idle_expires_at < ${now.toISOString()}::timestamptz
         or absolute_expires_at < ${now.toISOString()}::timestamptz
         or revoked_at < ${oneDayAgo.toISOString()}::timestamptz
      returning user_id, stage, last_seen_at
    ), latest as (
      select user_id, max(last_seen_at) as seen from expired where stage = 'full' group by user_id
    ), saved as (
      update users set last_session_at = latest.seen from latest
      where users.id = latest.user_id
        and (users.last_session_at is null or users.last_session_at < latest.seen)
    )
    select count(*)::int as total from expired
  `);
  const deletedExpiredSessions = removed.rows[0]?.total ?? 0;

  // Tombstones of deleted accounts expire with the longest possible session lifetime.
  await deps.db.delete(sessionTombstones).where(lt(sessionTombstones.expiresAt, now));

  const deletedRateLimits = await deps.db
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, oneDayAgo))
    .returning({ key: rateLimits.key });
  const deletedExpiredRateLimits = deletedRateLimits.length;

  // 3. Șterge audit_events mai vechi de 90 de zile iterând utilizatorii cu withUser (Ruling 5 — FORCE RLS).
  let deletedOldAuditEvents = 0;
  let deletedExpiredPortals = 0;
  const allUsers = await deps.db.select({ id: users.id }).from(users);
  for (const u of allUsers) {
    const deleted = await withUser(deps.db, u.id, async (tx) => {
      const expired = await tx
        .delete(portals)
        .where(and(eq(portals.userId, u.id), lte(portals.expiresAt, now)));
      deletedExpiredPortals += expired.rowCount ?? 0;
      return tx
        .delete(auditEvents)
        .where(and(eq(auditEvents.userId, u.id), lt(auditEvents.createdAt, auditCutoff)))
        .returning({ id: auditEvents.id });
    });
    deletedOldAuditEvents += deleted.length;
  }

  // 4. Procesează cererile deschise de resetare 2FA (mementouri la ziua 3 / ziua 6 și finalizare la ziua 7).
  let remindersSent = 0;
  let totpResetsCompleted = 0;

  const openRequests = await deps.db
    .select({
      id: totpResetRequests.id,
      userId: totpResetRequests.userId,
      requestedAt: totpResetRequests.requestedAt,
      effectiveAt: totpResetRequests.effectiveAt,
      reminder3At: totpResetRequests.reminder3At,
      reminder6At: totpResetRequests.reminder6At,
      email: users.email,
    })
    .from(totpResetRequests)
    .innerJoin(users, eq(totpResetRequests.userId, users.id))
    .where(and(isNull(totpResetRequests.cancelledAt), isNull(totpResetRequests.completedAt)));

  for (const req of openRequests) {
    if (req.effectiveAt.getTime() <= nowMs) {
      const completed = await deps.db.transaction(async (tx) => {
        const updated = await tx
          .update(totpResetRequests)
          .set({ completedAt: now })
          .where(
            and(
              eq(totpResetRequests.id, req.id),
              isNull(totpResetRequests.cancelledAt),
              isNull(totpResetRequests.completedAt),
            ),
          )
          .returning({ id: totpResetRequests.id });

        if (updated.length === 0) {
          return false;
        }

        await tx
          .update(users)
          .set({
            totpSecretEnc: null,
            totpPendingEnc: null,
            totpEnabledAt: null,
            totpLastCounter: null,
            updatedAt: now,
          })
          .where(eq(users.id, req.userId));

        await tx.delete(totpBackupCodes).where(eq(totpBackupCodes.userId, req.userId));
        await revokeSessions(tx, req.userId, undefined, now);
        return true;
      });

      if (completed) {
        deps.events?.disconnectUser(req.userId);
        totpResetsCompleted += 1;
        await audit(deps.db, req.userId, '2fa_resetat', { ip: '0.0.0.0', ua: 'system' }, now);
        const rendered = tplTotpResetDone();
        await sendMaintenanceMail(deps, {
          to: req.email,
          ...rendered,
          tag: 'totp_reset_done',
        });
      }
    } else {
      const requestedMs = req.requestedAt.getTime();
      if (nowMs >= requestedMs + REMINDER_6_MS) {
        if (req.reminder6At === null) {
          const updated = await deps.db
            .update(totpResetRequests)
            .set({ reminder6At: now })
            .where(
              and(
                eq(totpResetRequests.id, req.id),
                isNull(totpResetRequests.cancelledAt),
                isNull(totpResetRequests.completedAt),
                isNull(totpResetRequests.reminder6At),
              ),
            )
            .returning({ id: totpResetRequests.id });

          if (updated.length > 0) {
            const rendered = tplTotpLostReminder(req.effectiveAt, 1);
            const sent = await sendMaintenanceMail(deps, {
              to: req.email,
              ...rendered,
              tag: 'totp_lost_reminder',
            });
            if (sent) {
              remindersSent += 1;
            }
          }
        }
      } else if (nowMs >= requestedMs + REMINDER_3_MS) {
        if (req.reminder3At === null) {
          const updated = await deps.db
            .update(totpResetRequests)
            .set({ reminder3At: now })
            .where(
              and(
                eq(totpResetRequests.id, req.id),
                isNull(totpResetRequests.cancelledAt),
                isNull(totpResetRequests.completedAt),
                isNull(totpResetRequests.reminder3At),
              ),
            )
            .returning({ id: totpResetRequests.id });

          if (updated.length > 0) {
            const rendered = tplTotpLostReminder(req.effectiveAt, 4);
            const sent = await sendMaintenanceMail(deps, {
              to: req.email,
              ...rendered,
              tag: 'totp_lost_reminder',
            });
            if (sent) {
              remindersSent += 1;
            }
          }
        }
      }
    }
  }

  // Move, rather than duplicate, counters in a single transaction-safe statement.
  await deps.db.execute(sql`
    with aged as (
      delete from site_totals where day < ${localDay(now)}::date - 89 and left(metric,5)='flow_'
      returning metric,total
    )
    insert into site_flow_history(metric,total)
    select metric,sum(total)::bigint from aged group by metric
    on conflict(metric) do update set total=site_flow_history.total+excluded.total
  `);
  return {
    deletedUnverifiedUsers,
    deletedExpiredCodes,
    deletedExpiredSessions,
    deletedExpiredRateLimits,
    deletedOldAuditEvents,
    deletedExpiredPortals,
    remindersSent,
    totpResetsCompleted,
  };
}

export function startJobs(deps: AppDeps, intervalMs = 3_600_000): () => void {
  let running = false;

  const timer = setInterval(() => {
    if (running) {
      return;
    }
    running = true;
    void runMaintenance(deps)
      .catch((err: unknown) => {
        const errorName = err instanceof Error ? err.name : typeof err;
        const sqlState = extractSqlState(err);
        log('maintenance_error', {
          errorName,
          ...(sqlState ? { sqlState } : {}),
        });
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);

  timer.unref();

  return () => {
    clearInterval(timer);
  };
}
