import {
  MAX_PORTAL_REPLIES,
  PortalGuestCommand,
  PortalOwnerCommand,
  PortalOwnerResult,
  PortalReplies,
  PortalView,
} from '@terafolio/shared';
import { and, desc, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { Context, Hono } from 'hono';
import type { AppDeps } from '../app.js';
import {
  type AppEnv,
  getClientIp,
  getSession,
  parseJsonBody,
  requireSession,
} from '../auth/session.js';
import { withUser } from '../db/client.js';
import { portals, records, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { appHeader } from '../legacy-names.js';
import { ENUMERATION_FLOOR_MS, realLatency, withLatencyFloor } from '../security/latency.js';
import { rateLimit } from '../security/rate-limit.js';
import { hmac, ipTrunc } from '../security/server-crypto.js';
import { getUserLastSeq } from '../sync/service.js';

// Keep the guest projection independent of the owner response. Never select
// proof_hash, even in the therapist's session.
const guestFields = {
  locator: portals.locator,
  expiresAt: portals.expiresAt,
  revision: portals.revision,
  page: portals.page,
  reply: portals.reply,
};
const ownerFields = { ...guestFields, recordId: portals.recordId, wrap: portals.wrap };
type PortalRow = Pick<typeof portals.$inferSelect, keyof typeof ownerFields>;
function ownerResult(row?: PortalRow) {
  return PortalOwnerResult.parse({
    portal: row ? { ...row, expiresAt: row.expiresAt.toISOString() } : null,
  });
}

function missing(): never {
  throw new HttpError(404, 'not_found');
}
function conflict(): never {
  throw new HttpError(409, 'conflict');
}
function jsonOnly(c: Context<AppEnv>) {
  if (
    c.req.url.includes('?') ||
    c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    throw new HttpError(400, 'invalid_input');
}
function verifier(deps: AppDeps, { locator, proof }: { locator: string; proof: string }) {
  return hmac(deps.config.serverHmacSecret, 'portal-proof-v1|' + locator + '|' + proof);
}
async function limit(deps: AppDeps, bucket: string, value: string, count: number, seconds: number) {
  // Neither address, record id, locator nor account id enters the rate-limit table.
  const digest = hmac(deps.config.serverHmacSecret, 'portal-rate|' + bucket + '|' + value);
  const result = await rateLimit(
    deps.db,
    'portal:' + bucket + ':' + digest.toString('base64url'),
    count,
    seconds,
    deps.clock.now(),
  );
  if (!result.ok) throw new HttpError(429, 'rate_limited', result.retryAfterSec);
}

async function owner(deps: AppDeps, userId: string, cmd: PortalOwnerCommand) {
  const { recordId } = cmd;
  const owned = and(eq(portals.userId, userId), eq(portals.recordId, recordId));
  return withUser(deps.db, userId, async (tx) => {
    // Same lock order as sync. A concurrent tombstone either wins here or
    // removes the newly-created portal in the very transaction that writes it.
    const [verified] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.disabledAt), isNotNull(users.emailVerifiedAt)))
      .for('share');
    if (!verified) throw new HttpError(403, 'forbidden');
    const [source] = await tx
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.userId, userId),
          eq(records.id, recordId),
          eq(records.deleted, false),
          isNotNull(records.envelope),
        ),
      )
      .for('share');
    if (!source) missing();
    const now = deps.clock.now();
    if (cmd.op === 'create') {
      if (cmd.locator === cmd.proof) throw new HttpError(400, 'invalid_input');
      await tx.delete(portals).where(and(owned, lte(portals.expiresAt, now)));
      const [created] = await tx
        .insert(portals)
        .values({
          userId,
          recordId,
          locator: cmd.locator,
          proofHash: verifier(deps, cmd),
          wrap: cmd.wrap,
          page: cmd.page,
          expiresAt: new Date(now.getTime() + cmd.days * 86_400_000),
        })
        .onConflictDoNothing()
        .returning(ownerFields);
      if (!created) conflict();
      return ownerResult(created);
    }
    const [current] = await tx
      .select(ownerFields)
      .from(portals)
      .where(and(owned, gt(portals.expiresAt, now)))
      .for(cmd.op === 'read' ? 'share' : 'update');
    if (cmd.op === 'read') return ownerResult(current);
    if (!current || current.locator !== cmd.locator || current.expiresAt <= deps.clock.now())
      missing();
    if (current.revision !== cmd.revision) conflict();
    const matches = and(
      owned,
      eq(portals.locator, cmd.locator),
      eq(portals.revision, cmd.revision),
    );
    if (cmd.op === 'revoke') {
      await tx.delete(portals).where(matches);
      return ownerResult();
    }
    const [published] = await tx
      .update(portals)
      .set({ page: cmd.page, revision: cmd.revision + 1 })
      .where(matches)
      .returning(ownerFields);
    if (!published) conflict();
    return ownerResult(published);
  });
}

/** Only the first screen's question: which dossiers have a reply. Its text is read one by one. */
async function replies(deps: AppDeps, userId: string) {
  const rows = await withUser(deps.db, userId, (tx) =>
    tx
      .select({
        recordId: portals.recordId,
        iv: sql<string>`${portals.reply}->>'iv'`,
        expiresAt: portals.expiresAt,
      })
      .from(portals)
      .where(
        and(
          eq(portals.userId, userId),
          isNotNull(portals.reply),
          gt(portals.expiresAt, deps.clock.now()),
        ),
      )
      .orderBy(desc(portals.expiresAt))
      .limit(MAX_PORTAL_REPLIES),
  );
  return PortalReplies.parse({
    replies: rows.map((row) => ({ ...row, expiresAt: row.expiresAt.toISOString() })),
  });
}

async function guest(deps: AppDeps, cmd: PortalGuestCommand) {
  await limit(deps, 'link', cmd.locator, 12, 60);
  await limit(deps, 'hour', cmd.locator, 120, 3600);
  const hash = verifier(deps, cmd).toString('hex');
  // This transaction never adopts the owner's identity. PostgreSQL verifies
  // the keyed hash and account status before exposing any row to this scope.
  const { view, recipient } = await deps.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.portal_locator',${cmd.locator},true),
                                 set_config('app.portal_hash',${hash},true)`);
    const matching = eq(portals.locator, cmd.locator);
    const [current] = await tx
      .select(guestFields)
      .from(portals)
      .where(matching)
      .for(cmd.op === 'open' ? 'share' : 'update');
    if (!current || current.expiresAt <= deps.clock.now()) missing();
    let result = current;
    let userId: string | undefined;
    if (cmd.op === 'reply') {
      if (current.revision !== cmd.revision) conflict();
      const [saved] = await tx
        .update(portals)
        .set({ reply: cmd.reply, revision: cmd.revision + 1 })
        .where(and(matching, eq(portals.revision, cmd.revision)))
        .returning({ ...guestFields, userId: portals.userId });
      if (!saved) missing();
      ({ userId, ...result } = saved);
    }
    return {
      view: PortalView.parse({ ...result, expiresAt: result.expiresAt.toISOString() }),
      recipient: userId,
    };
  });
  if (recipient) await notify(deps, recipient);
  return view;
}

/** Open devices look for the reply at once. The reply is already saved, so nothing may fail here. */
async function notify(deps: AppDeps, userId: string) {
  try {
    deps.events?.publish(userId, await getUserLastSeq(deps.db, userId));
  } catch {
    // They find it at their next regular check.
  }
}

export function registerPortal(app: Hono<AppEnv>, deps: AppDeps) {
  app.post('/api/portal/owner', requireSession(deps, 'full', { passive: true }), async (c) => {
    const { userId } = getSession(c);
    if (appHeader(c, 'User') !== userId) throw new HttpError(403, 'forbidden');
    jsonOnly(c);
    await limit(deps, 'owner', userId, 60, 60);
    const command = await parseJsonBody(c, PortalOwnerCommand, 72 * 1024);
    return c.json(await owner(deps, userId, command));
  });
  app.get('/api/portal/replies', requireSession(deps, 'full', { passive: true }), async (c) => {
    const { userId } = getSession(c);
    if (appHeader(c, 'User') !== userId) throw new HttpError(403, 'forbidden');
    if (c.req.url.includes('?')) throw new HttpError(400, 'invalid_input');
    await limit(deps, 'replies', userId, 60, 60);
    return c.json(await replies(deps, userId));
  });
  // Deliberately independent of session cookies. The application's global
  // same-origin middleware still protects both JSON POST endpoints.
  app.post('/api/portal/guest', async (c) => {
    jsonOnly(c);
    await limit(deps, 'network', ipTrunc(getClientIp(c, deps.config.trustProxy)), 90, 60);
    return withLatencyFloor(deps.latency ?? realLatency, ENUMERATION_FLOOR_MS, async () => {
      const command = await parseJsonBody(c, PortalGuestCommand, 36 * 1024).catch(
        (err: unknown) => {
          if (err instanceof HttpError && err.status === 413) throw err;
          return missing();
        },
      );
      return c.json(await guest(deps, command));
    });
  });
}
