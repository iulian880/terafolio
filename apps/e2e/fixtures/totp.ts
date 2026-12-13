import { setTimeout as delay } from 'node:timers/promises';
import { TOTP, Secret } from 'otpauth';

const PERIOD = 30000;
const used = new Map<string, number>();
const totp = (secret: string) => new TOTP({ secret: Secret.fromBase32(secret) });

export function totpNow(secret: string, offset = 0) {
  return totp(secret).generate({ timestamp: Date.now() + offset * PERIOD });
}

/**
 * The server accepts window ±1 but never a counter at or below the last one used (replay
 * protection). Returns a code for a counter that has not been used yet, waiting only when the
 * next unused counter is more than one period ahead.
 */
export async function totpFresh(secret: string) {
  for (;;) {
    const now = Math.floor(Date.now() / PERIOD);
    const next = Math.max(now, (used.get(secret) ?? -1) + 1);
    if (next <= now + 1) {
      used.set(secret, next);
      return totp(secret).generate({ timestamp: next * PERIOD + 1 });
    }
    await delay((now + 1) * PERIOD - Date.now() + 50);
  }
}

/** A well-formed code that is outside the accepted window. */
export function totpWrong(secret: string) {
  return totpNow(secret, 5);
}
