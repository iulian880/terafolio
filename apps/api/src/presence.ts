import { PresenceSignal, type LivePage, type OnlineReport } from '@dc/shared';
import { and, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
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
type LiveRow = OnlineReport['online'][number];
const isWorkspace = (page: LivePage) => page !== 'h' && !guestPages.has(page);
type Span = { visible: number; since: number; elapsed: number };

// Only accumulated durations and the start of the current, uninterrupted display.
// Overlapping tabs on the same screen count as a single interval.
class Visit {
  private readonly spans = new Map<LivePage, Span>();
  private workspaceTabs = 0;
  private confirmedThrough = 0;
  tabs = 0;
  constructor(
    readonly number: number,
    readonly userId: string | null,
  ) {}

  enter(page: LivePage, now: number) {
    if (isWorkspace(page) && this.workspaceTabs++ === 0) this.confirmedThrough = now;
    const span = this.spans.get(page) ?? { visible: 0, since: now, elapsed: 0 };
    if (span.visible++ === 0) span.since = now;
    this.spans.set(page, span);
    this.tabs++;
  }

  leave(page: LivePage, now: number) {
    const span = this.spans.get(page);
    if (!span || !span.visible) return;
    if (isWorkspace(page)) this.workspaceTabs--;
    if (--span.visible === 0) {
      span.elapsed += Math.max(0, now - span.since);
      span.since = 0;
    }
    this.tabs--;
  }

  // One clock per account, even for multiple devices on different screens.
  // Advance synchronously before writing, so concurrent signals cannot overlap.
  confirm(now: number) {
    const elapsed = now - this.confirmedThrough;
    this.confirmedThrough = Math.max(this.confirmedThrough, now);
    return elapsed > 0 && elapsed < TTL ? elapsed : 0;
  }

  durations(now: number): LiveRow['durations'] {
    return Array.from(this.spans, ([page, span]) => {
      const current = span.visible ? Math.max(0, now - span.since) : 0;
      return {
        page,
        currentSeconds: span.visible ? Math.floor(current / 1000) : null,
        totalSeconds: Math.floor((span.elapsed + current) / 1000),
      };
    });
  }
}

type Active = { visit: Visit; session: Buffer | null; page: LivePage };
type Tab = { seq: number; expires: number; active: Active | null; timer: NodeJS.Timeout };

function validSession(now: Date) {
  return and(
    eq(sessions.stage, 'full'),
    isNull(sessions.revokedAt),
    isNull(users.disabledAt),
    isNotNull(users.emailVerifiedAt),
    gt(sessions.idleExpiresAt, now),
    gt(sessions.absoluteExpiresAt, now),
  );
}

// Only the account-wide time counter survives. Page names, visit details and
// sequence guards remain ephemeral in this single API process.
class Presence {
  private readonly tabs = new Map<string, Tab>();
  private readonly visits = new Map<string, Visit>();
  private serial = 0;
  constructor(private readonly deps: AppDeps) {}

  private detach(tab: Tab, now: number) {
    if (!tab.active) return;
    const { visit, page } = tab.active;
    visit.leave(page, Math.min(now, tab.expires));
    if (!visit.tabs && visit.userId) this.visits.delete(visit.userId);
    tab.active = null;
  }

  private expire(key: string, tab: Tab) {
    clearTimeout(tab.timer);
    this.detach(tab, tab.expires);
    this.tabs.delete(key);
  }

  private prune(now: number) {
    for (const [key, tab] of this.tabs) if (tab.expires <= now) this.expire(key, tab);
  }

  async record({ tab: key, seq, page }: PresenceSignal, session: Buffer | null) {
    const previous = this.tabs.get(key);
    if (previous && previous.seq >= seq) return;
    if (!previous && this.tabs.size >= LIMIT) return;
    let userId: string | null = null;
    if (session && page) {
      if (
        previous?.active?.session?.equals(session) &&
        previous.expires > this.deps.clock.now().getTime()
      ) {
        userId = previous.active.visit.userId;
      } else {
        // Only a new authenticated channel needs a lookup. No email in the presence store.
        const [row] = await this.deps.db
          .select({ user: sessions.userId })
          .from(sessions)
          .innerJoin(users, eq(users.id, sessions.userId))
          .where(and(eq(sessions.id, session), validSession(this.deps.clock.now())))
          .limit(1);
        if (!row) return;
        userId = row.user;
      }
    }
    const now = this.deps.clock.now().getTime();
    if (page && (!previous?.active || previous.expires <= now)) this.prune(now);
    // A newer signal may have arrived while resolving this session.
    const current = this.tabs.get(key);
    if (current && current.seq >= seq) return;
    if (!current && this.tabs.size >= LIMIT) return;
    const before = current?.active;
    const same = before && before.visit.userId === userId && current.expires > now;
    let active: Active | null = null;
    if (page) {
      const visit =
        (same ? before.visit : userId && this.visits.get(userId)) ||
        new Visit(++this.serial, userId);
      if (userId) this.visits.set(userId, visit);
      // Enter before detaching, so a heartbeat or a page switch never resets the visit.
      visit.enter(page, now);
      active = { visit, page, session };
    }
    if (current) {
      clearTimeout(current.timer);
      this.detach(current, now);
    }
    const timer = setTimeout(() => {
      const tab = this.tabs.get(key);
      if (tab?.timer === timer) this.expire(key, tab);
    }, TTL);
    timer.unref();
    this.tabs.set(key, { seq, expires: now + TTL, active, timer });

    // Hide beacons omit cookies. Attribute the closing interval only to a still-valid
    // session already bound to this tab. Timer expiry never credits an unseen tail.
    const closing =
      current &&
      current.expires > now &&
      before &&
      isWorkspace(before.page) &&
      (!page || before.visit === active?.visit);
    const visible = active && isWorkspace(active.page) ? active : closing ? before : null;
    if (visible?.session && visible.visit.userId) {
      const elapsed = visible.visit.confirm(now);
      if (elapsed) await this.addVisibleTime(visible.visit.userId, visible.session, elapsed);
    }
  }

  private async addVisibleTime(userId: string, session: Buffer, elapsed: number) {
    const now = this.deps.clock.now();
    const valid = this.deps.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, session), eq(sessions.userId, userId), validSession(now)));
    // Lock before reading the day boundaries, even across API instances.
    // One daily count and (on a milestone) one anonymous cohort increment.
    // Days use local calendar arithmetic, including 23/25-hour days.
    await this.deps.db.execute(sql`
      with prior as (
        select id, last_visible_day, first_visible_day,
          (${now.toISOString()}::timestamptz at time zone 'Europe/Bucharest')::date as today
        from users where id = ${userId} and exists (${valid}) for update
      ), updated as (
        update users u set visible_ms = u.visible_ms + ${elapsed},
          first_visible_day = coalesce(p.first_visible_day, p.today),
          last_visible_day = greatest(p.last_visible_day, p.today)
        from prior p where u.id = p.id
        returning p.today, p.last_visible_day, u.first_visible_day as cohort
      ), daily as (
        select today, cohort, today - cohort as age from updated
        where last_visible_day is null or last_visible_day < today
      )
      insert into site_totals(day, metric, total)
        select today, 'usage_active', 1 from daily
        union all
        select cohort, 'usage_d' || age, 1 from daily where age in (0, 1, 7, 30)
      on conflict (day, metric) do update set total = site_totals.total + excluded.total
    `);
  }

  async report(viewer: string): Promise<OnlineReport> {
    const now = this.deps.clock.now();
    this.prune(now.getTime());
    const requested = new Map<string, Buffer>();
    for (const tab of this.tabs.values()) {
      const session = tab.active?.session;
      if (session) requested.set(session.toString('hex'), session);
    }
    const ids = [...requested.values()];
    // Recheck revocation and expiry without touching lastSeenAt or loading account details.
    const active = ids.length
      ? await this.deps.db
          .select({ id: sessions.id, user: sessions.userId })
          .from(sessions)
          .innerJoin(users, eq(users.id, sessions.userId))
          .where(and(inArray(sessions.id, ids), validSession(now)))
      : [];
    const accounts = new Map(active.map((row) => [row.id.toString('hex'), row]));
    const visible = new Set<Visit>();
    // A heartbeat can replace a tab while the query is in flight. Consider the
    // latest page for validated sessions and leave new sessions to the next poll.
    for (const tab of this.tabs.values()) {
      if (!tab.active) continue;
      const { visit, session } = tab.active;
      if (!session) {
        visible.add(visit);
        continue;
      }
      const key = session.toString('hex');
      if (!requested.has(key)) continue;
      const account = accounts.get(key);
      if (!account || account.user !== visit.userId) {
        this.detach(tab, now.getTime());
        continue;
      }
      visible.add(visit);
    }
    const online: LiveRow[] = [];
    for (const visit of visible) {
      const durations = visit
        .durations(now.getTime())
        .filter((row) => row.page !== 'analytics' || visit.userId === viewer);
      const pages = durations.filter((p) => p.currentSeconds !== null).map((p) => p.page);
      if (!pages.length) continue;
      const kind = visit.userId === null ? 'guest' : visit.userId === viewer ? 'self' : 'account';
      online.push({ number: visit.number, kind, pages, durations });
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
    await state.record(signal, token ? sha256(token) : null);
    return c.body(null, 204);
  });
  app.get(
    '/api/analytics/live',
    requireSession(deps, 'full', { passive: true }),
    requireOwner,
    async (c) => c.json(await state.report(getSession(c).userId)),
  );
}
