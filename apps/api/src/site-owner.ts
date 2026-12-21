import { createHash } from 'node:crypto';
import type { Config } from './config.js';

// Pin an existing, verified account (including its creation time). A later registration
// with the same email, or even the same client-generated UUID, must not inherit access.
export function isSiteOwner(
  config: Config,
  user: { id: string; email: string; createdAt: Date; emailVerifiedAt: Date | null },
) {
  if (!config.analyticsOwner || !user.emailVerifiedAt) return false;
  const identity = [user.id, user.createdAt.getTime(), user.email.toLowerCase()].join(':');
  return createHash('sha256').update(identity).digest('hex') === config.analyticsOwner;
}
