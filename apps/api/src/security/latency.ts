import { log } from '../log.js';
import type { Mailer, MailMessage } from '../mail/mailer.js';

/** Monotonic time source and sleep, injectable so tests can fake both. */
export type Latency = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

export const realLatency: Latency = {
  now: () => performance.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Anti-enumeration floor for endpoints that must not reveal whether an account exists. */
export const ENUMERATION_FLOOR_MS = 400;

/** Runs `fn` and does not resolve before `floorMs` have passed since the call. */
export async function withLatencyFloor<T>(
  latency: Latency,
  floorMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const start = latency.now();
  try {
    return await fn();
  } finally {
    const elapsed = latency.now() - start;
    if (elapsed < floorMs) await latency.sleep(floorMs - elapsed);
  }
}

/**
 * Sends a mail without holding up the response. Failures are logged by error
 * name only: never the recipient, subject or body.
 */
export function sendMailInBackground(mailer: Mailer, message: MailMessage, logEvent: string): void {
  const onError = (err: unknown): void => {
    log(logEvent, { errorName: err instanceof Error ? err.name : typeof err });
  };
  try {
    mailer.send(message).catch(onError);
  } catch (err) {
    onError(err);
  }
}
