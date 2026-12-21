import { sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.js';
import { rateLimits } from '../db/schema.js';
import { hmac } from './server-crypto.js';

export type RateLimitResult = {
  ok: boolean;
  retryAfterSec: number;
};

export async function rateLimit(
  db: Db | Tx,
  key: string,
  limit: number,
  windowSec: number,
  now: Date,
): Promise<RateLimitResult> {
  if (!Number.isFinite(windowSec) || windowSec <= 0) {
    throw new RangeError('windowSec trebuie să fie un număr pozitiv');
  }

  const nowIso = now.toISOString();
  const rows = await db
    .insert(rateLimits)
    .values({
      key,
      windowStart: now,
      count: 1,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        windowStart: sql`CASE
          WHEN ${rateLimits.windowStart} + (${windowSec} * interval '1 second') <= ${nowIso}::timestamptz
          THEN ${nowIso}::timestamptz
          ELSE ${rateLimits.windowStart}
        END`,
        count: sql`CASE
          WHEN ${rateLimits.windowStart} + (${windowSec} * interval '1 second') <= ${nowIso}::timestamptz
          THEN 1
          ELSE ${rateLimits.count} + 1
        END`,
      },
    })
    .returning({
      windowStart: rateLimits.windowStart,
      count: rateLimits.count,
    });

  const row = rows[0];
  if (!row) {
    throw new Error('Interogarea rate_limits nu a returnat niciun rând');
  }

  if (row.count > limit) {
    const windowEndMs = row.windowStart.getTime() + windowSec * 1000;
    const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - now.getTime()) / 1000));
    return { ok: false, retryAfterSec };
  }

  return { ok: true, retryAfterSec: 0 };
}

/**
 * Rate-limit key for a per-email limit. The email is replaced by an HMAC under the server secret,
 * so `rate_limits` never holds an address in clear text (also after the account is deleted).
 */
export function emailRateKey(secret: Uint8Array, prefix: string, email: string): string {
  return `${prefix}:${hmac(secret, `rl-email|${email}`).toString('base64url')}`;
}
