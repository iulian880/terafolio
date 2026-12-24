import { AcceptTermsBody, LEGAL_VERSION } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { type AppEnv, getSession, parseJsonBody } from './session.js';

/**
 * Records the express acceptance of the legal documents in force by an existing account
 * (after an update). Only the current version can be accepted: an older page that still shows a
 * previous version gets `terms_outdated` and has to reload.
 */
export function handleAcceptTerms(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const body = await parseJsonBody(c, AcceptTermsBody);
    if (body.version !== LEGAL_VERSION) {
      throw new HttpError(409, 'terms_outdated');
    }
    const now = deps.clock.now();
    await deps.db
      .update(users)
      .set({ termsVersion: body.version, termsAcceptedAt: now, updatedAt: now })
      .where(eq(users.id, session.userId));
    return c.body(null, 204);
  };
}
