import { PresenceSignal, type LivePage, type OnlineReport } from '@dc/shared';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Hono, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppDeps } from './app.js';
import { getSession, requireSession, SESSION_COOKIE, type AppEnv } from './auth/session.js';
import { sessions, users } from './db/schema.js';
import { HttpError } from './errors.js';
import { readLimitedText } from './security/body-limit.js';
import { sha256 } from './security/server-crypto.js';

const TTL = 40_000;
const LIMIT = 2000;
const guestPages = new Set<LivePage>([
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'q',
  'protocolGuide',
  'calendarGuide',
  'offlineGuide',
  'terms',
  'privacy',
  'agreement',
]);
type Tab = {
  number: number;
  seq: number;
  expires: number;
  session: Buffer | null;
  page: LivePage | null;
  timer: NodeJS.Timeout;
};

// One API process. No writes, visitor profiles or location history. Empty entries are
// short-lived sequence guards against a delayed heartbeat reopening a closed tab.
class Presence {
  private readonly tabs = new Map<string, Tab>();
  private serial = 0;
  constructor(private readonly deps: AppDeps) {}

  record({ tab, seq, page }: PresenceSignal, session: Buffer | null) {
    const current = this.tabs.get(tab);
    if (current && current.seq >= seq) return;
    if (!current && this.tabs.size >= LIMIT) return;
    if (current) clearTimeout(current.timer);
    const timer = setTimeout(() => this.tabs.delete(tab), TTL);
    timer.unref();
    this.tabs.set(tab, {
      number: current?.number ?? ++this.serial,
      seq,
      page,
      session: page ? session : null,
      expires: this.deps.clock.now().getTime() + TTL,
      timer,
    });
  }

  async report(viewer: string): Promise<OnlineReport> {
    const now = this.deps.clock.now();
    const ids: Buffer[] = [];
    for (const [key, tab] of this.tabs) {
      if (tab.expires <= now.getTime()) {
        clearTimeout(tab.timer);
        this.tabs.delete(key);
      } else if (tab.session) ids.push(tab.session);
    }
    // Validate against the existing sessions only when the owner is watching. This also
    // drops revoked/expired sessions immediately, without touching lastSeenAt or idle TTL.
    const active = ids.length
      ? await this.deps.db
          .select({ id: sessions.id, user: sessions.userId })
          .from(sessions)
          .innerJoin(users, eq(users.id, sessions.userId))
          .where(
            and(
              inArray(sessions.id, ids),
              eq(sessions.stage, 'full'),
              isNull(sessions.revokedAt),
              isNull(users.disabledAt),
              gt(sessions.idleExpiresAt, now),
              gt(sessions.absoluteExpiresAt, now),
            ),
          )
      : [];
    const accounts = new Map(active.map((row) => [row.id.toString('hex'), row.user]));
    const byUser = new Map<string, OnlineReport['online'][number]>();
    const online: OnlineReport['online'] = [];
    for (const tab of this.tabs.values()) {
      if (!tab.page) continue;
      if (!tab.session) {
        online.push({ number: tab.number, kind: 'guest', pages: [tab.page] });
        continue;
      }
      const user = accounts.get(tab.session.toString('hex'));
      if (!user || (tab.page === 'analytics' && user !== viewer)) continue;
      const existing = byUser.get(user);
      if (existing) {
        if (!existing.pages.includes(tab.page)) existing.pages.push(tab.page);
      } else {
        const row: OnlineReport['online'][number] = {
          number: tab.number,
          kind: user === viewer ? 'self' : 'account',
          pages: [tab.page],
        };
        byUser.set(user, row);
        online.push(row);
      }
    }
    return { online };
  }
}

export function registerPresence(
  app: Hono<AppEnv>,
  deps: AppDeps,
  requireOwner: MiddlewareHandler<AppEnv>,
  isRobot: (ua: string) => boolean,
) {
  const state = new Presence(deps);
  app.post('/api/presence', async (c) => {
    if (
      !deps.config.analyticsOwner ||
      c.req.header('dnt') === '1' ||
      c.req.header('sec-gpc') === '1' ||
      isRobot(c.req.header('user-agent') ?? '')
    )
      return c.body(null, 204);
    const text = await readLimitedText(c.req.raw, 160);
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'invalid_input');
    }
    const signal = PresenceSignal.parse(value);
    const token = getCookie(c, SESSION_COOKIE);
    if (signal.page && !token && !guestPages.has(signal.page)) return c.body(null, 204);
    state.record(signal, token ? sha256(token) : null);
    return c.body(null, 204);
  });
  app.get(
    '/api/analytics/live',
    requireSession(deps, 'full', { passive: true }),
    requireOwner,
    async (c) => c.json(await state.report(getSession(c).userId)),
  );
}
