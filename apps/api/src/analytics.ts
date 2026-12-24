import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  BROWSER_COUNTERS,
  CLIENT_RELEASES,
  RELEASE,
  pageIds,
  publicPage,
  siteActions,
  validFlow,
  type SiteReport,
} from '@terafolio/shared';
import { sql } from 'drizzle-orm';
import type { Hono } from 'hono';
import { registerPresence } from './presence.js';
import type { AppDeps } from './app.js';
import { type AppEnv, requireSession } from './auth/session.js';
import { siteTotals } from './db/schema.js';
import { HttpError } from './errors.js';
import { experiments, registerExperiments } from './experiments.js';
import { log } from './log.js';
import { readLimitedText } from './security/body-limit.js';
import { registerAdminAccess, requireSiteOwner } from './site-owner.js';

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' });
export const localDay = (date: Date) => dayFormat.format(date);
const actions = new Set<string>([...siteActions, ...pageIds.map((id) => 'view_' + id)]);
const browserCounters = new Set<string>(
  CLIENT_RELEASES.flatMap((version) =>
    BROWSER_COUNTERS.map((kind) => 'app_' + version + '_' + kind),
  ),
);
function device(ua: string) {
  if (/iPad|tablet|android(?!.*mobile)/i.test(ua)) return 'tablet';
  return /mobile|android|iphone/i.test(ua) ? 'phone' : 'other';
}
const sources = [
  ['chatgpt', /^(chatgpt(\.com)?|chat\.openai\.com|openai)$/],
  ['claude', /^(claude(\.ai)?|anthropic)$/],
  ['gemini', /^(gemini(\.google\.com)?|bard\.google\.com)$/],
  ['perplexity', /^(perplexity(\.ai)?|perplexity\.com)$/],
  ['copilot', /^copilot(\.microsoft\.com)?$/],
  ['google', /^google(\.com|\.ro|\.co\.uk|\.[a-z]{2})?$/],
  ['bing', /^bing(\.com)?$/],
  ['other_search', /^(duckduckgo\.com|search\.yahoo\.com|ecosia\.org|search\.brave\.com)$/],
  [
    'social',
    /^(facebook|instagram|linkedin|tiktok|x|reddit)(\.com)?$|^(t\.co|t\.me|wa\.me|l\.facebook\.com|l\.instagram\.com)$/,
  ],
  ['github', /^github(\.com)?$/],
] as const;

export function referral(url: URL, referrer: string | null) {
  const campaign = url.searchParams.get('utm_source');
  let ref: URL | undefined;
  try {
    if (referrer) ref = new URL(referrer);
  } catch {
    /* unknown */
  }
  if (!campaign && ref?.origin === url.origin) return 'internal';
  const source = (campaign || ref?.hostname || '').toLowerCase().replace(/^www\./, '');
  if (!source) return 'direct';
  return sources.find(([, pattern]) => pattern.test(source))?.[0] ?? 'other';
}

const robots = [
  ['openai', /OAI-SearchBot|ChatGPT-User/i],
  ['claude', /Claude-SearchBot|Claude-User/i],
  ['perplexity', /Perplexity(Bot|-User)/i],
  ['google', /Googlebot|GoogleOther/i],
  ['bing', /bingbot/i],
  [
    'other',
    /bot|spider|crawler|facebookexternalhit|preview|HeadlessChrome|curl\/|wget\/|python-requests/i,
  ],
] as const;

const outcomes = new Map([
  ['POST /api/auth/register', 'registered'],
  ['POST /api/auth/verify-email', 'verified'],
  ['POST /api/auth/login', 'login'],
  ['POST /api/auth/2fa/confirm', 'secured'],
  ['POST /api/sync/push', 'push'],
  ['GET /api/sync/pull', 'pull'],
  ['POST /api/auth/recovery/complete', 'recovered'],
]);

// Only bounded daily counters live in memory. No event log or identifiers. A slow or
// unavailable analytics table must never block a login or a sync.
export class SiteCounters {
  private pending = new Map<string, number>();
  private flowDay = '';
  private flowKinds = new Set<string>();
  private writing?: Promise<void>;
  constructor(private readonly deps: Pick<AppDeps, 'db' | 'clock'>) {}
  private add(metric: string, n = 1) {
    const key = localDay(this.deps.clock.now()) + ':' + metric;
    this.pending.set(key, (this.pending.get(key) ?? 0) + n);
  }
  private observe(
    req: Request,
    path: string,
    status: number,
    ms: number,
    login: AppEnv['Variables']['loginOutcome'],
  ) {
    if (req.headers.get('dnt') === '1' || req.headers.get('sec-gpc') === '1') return;
    if (req.method === 'GET' && status === 200) {
      const page = publicPage(path);
      const resource =
        path === '/llms.txt'
          ? 'llms'
          : path === '/robots.txt'
            ? 'robots'
            : path === '/sitemap.xml'
              ? 'sitemap'
              : null;
      if (resource) this.add('file_' + resource);
      if (page || resource) {
        const ua = req.headers.get('user-agent') ?? '';
        const robot = robots.find(([, regex]) => regex.test(ua))?.[0];
        if (robot) this.add('bot_' + robot);
        else if (page) {
          this.add('html');
          this.add('source_' + referral(new URL(req.url), req.headers.get('referer')));
          this.add('device_' + device(ua));
        }
      }
    }
    if (
      !path.startsWith('/api/') ||
      path === '/api/healthz' ||
      path === '/api/analytics' ||
      path === '/api/analytics/live' ||
      path === '/api/admin/online-accounts' ||
      path === '/api/admin/access' ||
      path === '/api/admin/experiments' ||
      path === '/api/feedback' ||
      path === '/api/admin/registered-accounts' ||
      path.startsWith('/api/portal/') ||
      path.startsWith('/api/calendar/') ||
      path === '/api/presence' ||
      path === '/api/site-event' ||
      path === '/api/sync/events' ||
      path === '/api/auth/me'
    )
      return;
    this.add('requests');
    const deviceClass = device(req.headers.get('user-agent') ?? '');
    this.add('api_' + RELEASE + '_request_' + deviceClass);
    if (status >= 500) this.add('api_' + RELEASE + '_error_' + deviceClass);
    this.add('time_ms', Math.round(ms));
    if (ms >= 1000) this.add('slow');
    if (status >= 500) this.add('errors');
    else if (status === 429) this.add('limited');
    else if (status >= 400) this.add('rejected');
    const outcome = outcomes.get(req.method + ' ' + path);
    if (outcome === 'login') {
      if (login === 'full') this.add('login');
      else if (status === 401 && login !== 'challenge') this.add('login_denied');
    } else if (outcome && status >= 200 && status < 300) this.add(outcome);
    if ((outcome === 'push' || outcome === 'pull') && status >= 400) this.add('sync_error');
  }

  flush(): Promise<void> {
    if (this.writing) return this.writing;
    if (!this.pending.size) return Promise.resolve();
    const values = [...this.pending].map(([key, total]) => ({
      day: key.slice(0, 10),
      metric: key.slice(11),
      total,
    }));
    this.pending.clear();
    this.writing = this.deps.db
      .insert(siteTotals)
      .values(values)
      .onConflictDoUpdate({
        target: [siteTotals.day, siteTotals.metric],
        set: { total: sql`site_totals.total + excluded.total` },
      })
      .then(() => {})
      .catch(() => {
        for (const row of values) {
          const key = row.day + ':' + row.metric;
          if (this.pending.size < 512 || this.pending.has(key))
            this.pending.set(key, (this.pending.get(key) ?? 0) + row.total);
        }
        log('site_totals_unavailable');
      })
      .finally(() => {
        this.writing = undefined;
      });
    return this.writing;
  }

  register(app: Hono<AppEnv>, deps: AppDeps) {
    app.use('*', async (c, next) => {
      const start = performance.now();
      await next();
      this.observe(
        c.req.raw,
        c.req.path,
        c.res.status,
        performance.now() - start,
        c.get('loginOutcome'),
      );
    });
    app.post('/api/site-event', async (c) => {
      const action = await readLimitedText(c.req.raw, 48);
      const flow = validFlow(action);
      const browser = browserCounters.has(action);
      if (!actions.has(action) && !flow && !browser) throw new HttpError(400, 'invalid_input');
      if (
        c.req.header('dnt') !== '1' &&
        c.req.header('sec-gpc') !== '1' &&
        !robots.some(([, regex]) => regex.test(c.req.header('user-agent') ?? ''))
      ) {
        if (flow) {
          const day = localDay(deps.clock.now());
          if (this.flowDay !== day) {
            this.flowDay = day;
            this.flowKinds.clear();
          }
          if (this.flowKinds.size >= 256 && !this.flowKinds.has(action)) return c.body(null, 204);
          this.flowKinds.add(action);
        }
        this.add(browser ? action + '_' + device(c.req.header('user-agent') ?? '') : action);
      }
      return c.body(null, 204);
    });
    const requireOwner = requireSiteOwner(deps);
    registerAdminAccess(app, deps);
    registerExperiments(app, deps, requireOwner, () => localDay(deps.clock.now()));
    registerPresence(app, deps, requireOwner, (ua) => robots.some(([, regex]) => regex.test(ua)));
    app.get('/api/analytics', requireSession(deps, 'full'), requireOwner, async (c) => {
      await this.flush();
      const now = deps.clock.now();
      const today = localDay(now);
      const quota = deps.blobQuotaBytes ?? ACCOUNT_BLOB_QUOTA_BYTES;
      const result = await deps.db.execute<
        SiteReport['accounts'] & { storage: NonNullable<SiteReport['storage']> }
      >(sql`
     with last_activity as (
       select user_id, max(last_seen_at) as recent from sessions where stage='full' group by user_id
     ), active_accounts as (
       select email_verified_at, totp_enabled_at, last_visible_day, storage_bytes,
         greatest(users.last_session_at, last_activity.recent) as seen
       from users left join last_activity on users.id=last_activity.user_id where disabled_at is null
     )
     select count(*)::int as total,
      json_build_object('used',coalesce(sum(storage_bytes),0),'database',pg_database_size(current_database()),
        'quota',${quota}::bigint,'nearQuota',count(*) filter (where storage_bytes >= ${Math.ceil(quota * 0.8)}::bigint)) as storage,
      count(email_verified_at)::int as verified, count(totp_enabled_at)::int as secured,
      (count(*) filter (where last_visible_day = ${today}::date))::int as dau,
      (count(*) filter (where last_visible_day between ${today}::date - 6 and ${today}::date))::int as wau,
      (count(*) filter (where last_visible_day between ${today}::date - 29 and ${today}::date))::int as mau,
      (count(*) filter (where seen >= ${now.toISOString()}::timestamptz - interval '24 hours'))::int as day,
      (count(*) filter (where seen >= ${now.toISOString()}::timestamptz - interval '7 days'))::int as week,
      (count(*) filter (where seen >= ${now.toISOString()}::timestamptz - interval '30 days'))::int as month
     from active_accounts`);
      const rows = await deps.db.execute<{
        day: string | null;
        metrics: Record<string, number>;
      }>(sql`
       with confirmed as (
         select (email_verified_at at time zone 'Europe/Bucharest')::date as day, first_visible_day
         from users where disabled_at is null and email_verified_at is not null
       ), cohorts as (
         select day, count(*) as eligible,
           count(*) filter (where first_visible_day between day and day + 6) as activated
         from confirmed where day > (select min(day) from site_totals where metric = 'usage_started')
         group by day
       ), daily as (
         select day, metric, total from site_totals
         union all select day, 'usage_verified', eligible from cohorts
         union all select day, 'usage_activated', activated from cohorts
       )
       select day::text, json_object_agg(metric,total) as metrics from daily
       where day <= ${today}::date group by day
       union all
       select null,coalesce(json_object_agg(metric,total),'{}'::json) from site_flow_history
       order by day nulls last`);
      const current = result.rows[0];
      if (!current) throw new Error('Empty account totals');
      const { storage, ...accounts } = current;
      const olderFlows = rows.rows.pop()?.metrics ?? {};
      const days = rows.rows.flatMap((row) =>
        row.day ? [{ day: row.day, metrics: row.metrics }] : [],
      );
      return c.json({
        today,
        accounts,
        days,
        olderFlows,
        storage,
        release: RELEASE,
        experiments: await experiments(deps),
      } satisfies SiteReport);
    });
  }
}
