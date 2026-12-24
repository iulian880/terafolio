import { RegisteredQuery } from '@terafolio/shared';
import type { Hono } from 'hono';
import type { AppDeps } from '../app.js';
import { type AppEnv, parseJsonBody, requireSession } from '../auth/session.js';
import { handleAuditList } from './audit-list.js';
import { handleDeleteAccount } from './delete-account.js';
import { requireSiteOwner } from '../site-owner.js';
import { listOnlineAccounts } from './online-accounts.js';
import { listRegisteredAccounts } from './registered-accounts.js';
import { handleListSessions, handleRevokeOtherSessions, handleRevokeSession } from './sessions.js';

/** Session management lives under /api/auth (body limit + rate limits already apply there). */
export function registerSessionRoutes(router: Hono<AppEnv>, deps: AppDeps): void {
  router.get('/sessions', requireSession(deps, 'full'), handleListSessions(deps));
  router.post(
    '/sessions/revoke-others',
    requireSession(deps, 'full'),
    handleRevokeOtherSessions(deps),
  );
  router.post('/sessions/:id/revoke', requireSession(deps, 'full'), handleRevokeSession(deps));
}

export function registerAccountRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  // Send search text in the body to keep email addresses out of URLs and access logs.
  app.post(
    '/api/admin/registered-accounts',
    requireSession(deps, 'full', { passive: true }),
    requireSiteOwner(deps),
    async (c) => {
      const input = await parseJsonBody(c, RegisteredQuery, 2048);
      return c.json(await listRegisteredAccounts(deps.db, input));
    },
  );
  app.get(
    '/api/admin/online-accounts',
    requireSession(deps, 'full', { passive: true }),
    requireSiteOwner(deps),
    async (c) => c.json(await listOnlineAccounts(deps)),
  );
  app.get('/api/audit', requireSession(deps, 'full'), handleAuditList(deps));
  app.delete('/api/account', requireSession(deps, 'full'), handleDeleteAccount(deps));
}
