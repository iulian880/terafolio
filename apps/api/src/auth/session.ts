import { getConnInfo } from '@hono/node-server/conninfo';
import type { RememberDevice } from '@terafolio/shared';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { z } from 'zod';
import type { Clock } from '../clock.js';
import type { Db, Tx } from '../db/client.js';
import { deletedSessions, sessions, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { appHeader, LEGACY_SESSION_COOKIE } from '../legacy-names.js';
import { MAX_AUTH_BODY_BYTES, readLimitedText } from '../security/body-limit.js';
import { ipTrunc, randomToken, sha256 } from '../security/server-crypto.js';

export const SESSION_COOKIE = '__Host-terafolio_session';

export const SESSION_IDLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const rememberedDays = { '30': 30, '90': 90, always: 365 } as const;

function deadlines(now: Date, remember?: RememberDevice | null) {
  const duration = remember ? rememberedDays[remember] * DAY_MS : undefined;
  return {
    idleExpiresAt: new Date(now.getTime() + (duration ?? SESSION_IDLE_TTL_MS)),
    absoluteExpiresAt: new Date(now.getTime() + (duration ?? SESSION_ABSOLUTE_TTL_MS)),
  };
}

export type SessionStage = 'onboarding' | 'full';

export type SessionInfo = {
  id: Buffer;
  userId: string;
  stage: SessionStage;
  rememberDevice: RememberDevice | null;
  adminVerifiedAt: Date | null;
};

export type AppEnv = {
  Variables: {
    session?: SessionInfo;
    loginOutcome?: 'full' | 'challenge';
  };
};

export type SessionMeta = {
  ip: string;
  ua: string;
};

export type SessionDeps = {
  db: Db;
  clock: Clock;
};

function getSocketIp(c: Context): string {
  try {
    const addr = getConnInfo(c).remote.address?.trim();
    if (addr) {
      return addr;
    }
  } catch {
    // În mediul de test fără socket Node (`app.request`), `getConnInfo` poate arunca.
  }

  const env = c.env as { incoming?: { socket?: { remoteAddress?: unknown } } } | undefined;
  const fallbackAddr = env?.incoming?.socket?.remoteAddress;
  if (typeof fallbackAddr === 'string' && fallbackAddr.trim().length > 0) {
    return fallbackAddr.trim();
  }

  return '0.0.0.0';
}

export function getClientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) {
      const last = xff
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .at(-1);
      if (last) {
        return last;
      }
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) {
      return realIp;
    }
  }
  return getSocketIp(c);
}

export function getRequestMeta(c: Context, trustProxy: boolean): SessionMeta {
  return {
    ip: getClientIp(c, trustProxy),
    ua: c.req.header('user-agent') ?? '',
  };
}

export async function parseJsonBody<T>(
  c: Context,
  schema: z.ZodType<T>,
  maxBytes = MAX_AUTH_BODY_BYTES,
): Promise<T> {
  const rawText = await readLimitedText(c.req.raw, maxBytes);
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, 'invalid_input');
  }
  return schema.parse(raw);
}

export function getSession(c: Context<AppEnv>): SessionInfo {
  const session = c.get('session');
  if (!session) {
    throw new HttpError(401, 'unauthorized');
  }
  return session;
}

export async function createSession(
  db: Db | Tx,
  userId: string,
  stage: SessionStage,
  meta: SessionMeta,
  now: Date,
  rememberDevice?: RememberDevice,
  adminVerifiedAt?: Date,
): Promise<string> {
  const token = randomToken(32);
  const id = sha256(token);

  await db.insert(sessions).values({
    id,
    userId,
    stage,
    createdAt: now,
    lastSeenAt: now,
    rememberDevice: rememberDevice ?? null,
    adminVerifiedAt,
    ...deadlines(now, stage === 'full' ? rememberDevice : null),
    ipTrunc: ipTrunc(meta.ip),
    userAgent: meta.ua.slice(0, 256),
  });

  return token;
}

/** The session token of this request, also from a browser that signed in before the rename. */
export function sessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE) || getCookie(c, LEGACY_SESSION_COOKIE);
}

function expireCookie(c: Context, name: string): void {
  c.header('Set-Cookie', `${name}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`, {
    append: true,
  });
}

function dropLegacyCookie(c: Context): void {
  if (getCookie(c, LEGACY_SESSION_COOKIE) !== undefined) expireCookie(c, LEGACY_SESSION_COOKIE);
}

export function setSessionCookie(c: Context, token: string, remember?: RememberDevice): void {
  const expiry = remember ? `; Max-Age=${rememberedDays[remember] * 86400}` : '';
  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/${expiry}`,
    {
      append: true,
    },
  );
  dropLegacyCookie(c);
}

export function clearSessionCookie(c: Context): void {
  expireCookie(c, SESSION_COOKIE);
  dropLegacyCookie(c);
}

export function requireSession(
  deps: SessionDeps,
  stage: 'onboarding' | 'full' | 'any',
  options: { passive?: boolean } = {},
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = sessionToken(c);
    if (!token) {
      throw new HttpError(401, 'unauthorized');
    }

    const id = sha256(token);
    const rows = await deps.db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        stage: sessions.stage,
        rememberDevice: sessions.rememberDevice,
        adminVerifiedAt: sessions.adminVerifiedAt,
        revokedAt: sessions.revokedAt,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        disabledAt: users.disabledAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      const tomb = await deps.db
        .select({ id: deletedSessions.id })
        .from(deletedSessions)
        .where(eq(deletedSessions.id, id))
        .limit(1);
      throw new HttpError(401, tomb.length > 0 ? 'account_deleted' : 'unauthorized');
    }

    const now = deps.clock.now();
    const nowMs = now.getTime();
    if (
      row.revokedAt !== null ||
      row.disabledAt !== null ||
      nowMs >= row.idleExpiresAt.getTime() ||
      nowMs >= row.absoluteExpiresAt.getTime()
    ) {
      throw new HttpError(401, 'unauthorized');
    }

    const expectedUser = appHeader(c, 'User');
    if (expectedUser !== undefined && expectedUser !== row.userId) {
      throw new HttpError(401, 'unauthorized');
    }
    if (stage === 'full' && row.stage === 'onboarding') {
      throw new HttpError(403, 'onboarding_required');
    }
    if (stage === 'onboarding' && row.stage === 'full') {
      throw new HttpError(403, 'forbidden');
    }

    c.set('session', {
      id: row.id,
      userId: row.userId,
      stage: row.stage,
      rememberDevice: row.rememberDevice,
      adminVerifiedAt: row.adminVerifiedAt,
    });
    // Automated updates must not keep an idle account signed in.
    if (options.passive) return next();
    const nextIdleMs = Math.min(nowMs + SESSION_IDLE_TTL_MS, row.absoluteExpiresAt.getTime());
    const remember = row.stage === 'full' ? row.rememberDevice : null;
    // Refresh on return to the app only. A background sync must not keep a device signed in.
    const renew = remember === 'always' && c.req.path === '/api/auth/me';
    await deps.db
      .update(sessions)
      .set({
        lastSeenAt: now,
        ...(renew
          ? deadlines(now, 'always')
          : remember
            ? {}
            : { idleExpiresAt: new Date(nextIdleMs) }),
      })
      .where(eq(sessions.id, row.id));

    await next();
    if (renew && c.res.ok) setSessionCookie(c, token, 'always');
  };
}

export async function revokeSessions(
  db: Db | Tx,
  userId: string,
  exceptId?: Buffer,
  now: Date = new Date(),
): Promise<void> {
  const condition = exceptId
    ? and(eq(sessions.userId, userId), isNull(sessions.revokedAt), ne(sessions.id, exceptId))
    : and(eq(sessions.userId, userId), isNull(sessions.revokedAt));

  await db.update(sessions).set({ revokedAt: now }).where(condition);
}

export async function revokeSessionById(db: Db, id: Buffer, now: Date): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt)));
}

export async function upgradeSession(
  db: Db | Tx,
  session: Pick<SessionInfo, 'id' | 'rememberDevice'>,
  now: Date,
): Promise<void> {
  await db
    .update(sessions)
    .set({ stage: 'full', ...deadlines(now, session.rememberDevice) })
    .where(eq(sessions.id, session.id));
}

export function rememberAfterSetup(c: Context<AppEnv>, session: SessionInfo): void {
  const token = sessionToken(c);
  if (session.stage === 'onboarding' && session.rememberDevice && token)
    setSessionCookie(c, token, session.rememberDevice);
}
