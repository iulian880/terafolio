import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Hono } from 'hono';
import { CalendarCommand, CalendarReply } from '@terafolio/shared';
import {
  parseJsonBody,
  requireSession,
  getSession,
  getClientIp,
  type AppEnv,
} from '../auth/session.js';
import { hmac, ipTrunc } from '../security/server-crypto.js';
import type { AppDeps } from '../app.js';
import { appHeader } from '../legacy-names.js';
import { rateLimit } from '../security/rate-limit.js';
import { ProviderError, type GoogleConfig } from './provider.js';
import { appleCalendar } from './apple.js';
import { googleCalendar } from './google.js';

const credential = z.object({
  web: z.object({
    client_id: z
      .string()
      .max(512)
      .regex(/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/),
    client_secret: z.string().min(8).max(512),
    redirect_uris: z.array(z.string()),
  }),
});
export function readGoogleCredential(input: unknown, origin: string): GoogleConfig | null {
  const res = credential.safeParse(input);
  const redirectUri = origin + '/calendar/google';
  if (!res.success || !res.data.web.redirect_uris.includes(redirectUri)) return null;
  return {
    clientId: res.data.web.client_id,
    clientSecret: res.data.web.client_secret,
    redirectUri,
  };
}
async function googleConfig(deps: AppDeps) {
  const path = deps.config.googleCalendarConfig;
  if (!path) return null;
  try {
    return readGoogleCredential(JSON.parse(await readFile(path, 'utf8')), deps.config.publicOrigin);
  } catch {
    return null;
  }
}

export function registerCalendar(app: Hono<AppEnv>, deps: AppDeps) {
  const auth = requireSession(deps, 'full', { passive: true });
  app.get('/api/calendar/config', auth, async (c) => {
    const google = await googleConfig(deps);
    return c.json({ clientId: google?.clientId ?? null });
  });
  app.post('/api/calendar/sync', auth, async (c) => {
    const owner = getSession(c).userId;
    if (appHeader(c, 'User') !== owner) return c.json({ error: 'forbidden' }, 403);
    if (
      c.req.url.includes('?') ||
      c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
    )
      return c.json({ error: 'invalid_input' }, 400);
    const command = await parseJsonBody(c, CalendarCommand, 12 * 1024);
    if (command.op === 'sync') {
      const a = command.action;
      if (a.op === 'list' || a.op === 'put') {
        const span =
          a.op === 'list'
            ? Date.parse(a.to) - Date.parse(a.from)
            : Date.parse(a.end) - Date.parse(a.start);
        if (!Number.isFinite(span) || span <= 0 || span > (a.op === 'list' ? 366 : 1) * 86400000)
          return c.json({ error: 'invalid_input' }, 400);
      }
    }
    const setup = command.op !== 'sync';
    const counters: Array<[string, string, number, number]> = [
      [setup ? 'connect' : 'sync', owner, setup ? 10 : 100, setup ? 600 : 60],
      ['net', ipTrunc(getClientIp(c, deps.config.trustProxy)), 600, 60],
    ];
    if (command.provider === 'apple') counters.push(['apple', command.email.toLowerCase(), 90, 60]);
    for (const [name, id, n, seconds] of counters) {
      const key =
        'cal:' +
        name +
        ':' +
        hmac(deps.config.serverHmacSecret, 'calendar|' + id).toString('base64url');
      const limit = await rateLimit(deps.db, key, n, seconds, deps.clock.now());
      if (!limit.ok)
        return c.json({ error: 'rate_limited', retryAfterSec: limit.retryAfterSec }, 429);
    }
    try {
      if (command.provider === 'google') {
        const google = await googleConfig(deps);
        if (!google) return c.json({ kind: 'failure', reason: 'disabled' });
        return c.json(CalendarReply.parse(await googleCalendar(command, google)));
      }
      return c.json(CalendarReply.parse(await appleCalendar(command)));
    } catch (e) {
      // Never expose provider bodies, request details or credentials in logs or responses.
      return c.json({
        kind: 'failure',
        reason: e instanceof ProviderError ? e.reason : 'unavailable',
      });
    }
  });
}
