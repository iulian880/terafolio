import { ApiErrorSchema, type ErrorCode } from '@terafolio/shared';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    public readonly retryAfterSec?: number,
  ) {
    super(code);
  }
}
export class NetworkError extends Error {}
/**
 * No answer, or a server that restarts or fails: what works without internet works then too, on the
 * copy this device has.
 */
export const isUnreachable = (e: unknown) =>
  e instanceof NetworkError || (e instanceof ApiError && e.status >= 500);

let scope: () => string | null = () => null;
let generation = 0;
export function bindAccount(provider: () => string | null) {
  scope = provider;
}
export function invalidateRequests() {
  generation++;
}
type RequestHeaders = Record<string, string>;

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  headers?: RequestHeaders,
  method: 'GET' | 'POST' | 'DELETE' = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  const before = generation;
  const owner = scope();
  if (
    owner &&
    /^\/(?:auth\/(?:me|logout|2fa\/(?!lost\/(?:request|confirm))|unlock|verify-email|device-reset|password|sessions)|recovery-code|admin\/(?:access|experiments|online-accounts|registered-accounts)$|feedback$|analytics(?=$|[/?])|audit(?=$|[/?])|account(?=$|[/?]))/.test(
      path,
    )
  ) {
    headers = { 'X-Terafolio-User': owner, ...headers };
  }
  // The version before 2026-12-24 knows only this name. If the server is taken back to it, this is
  // what still refuses a tab whose account is no longer the one signed in.
  const account = headers?.['X-Terafolio-User'];
  if (account) headers = { ...headers, 'X-DC-User': account };
  let response: Response;
  let raw: string;
  const timeout = AbortSignal.timeout(30000);
  const interrupt = signal ? new AbortController() : undefined;
  const abort = () => interrupt?.abort();
  try {
    if (signal && interrupt) {
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      timeout.addEventListener('abort', abort, { once: true });
    }
    response = await fetch('/api' + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: interrupt?.signal ?? timeout,
      ...(signal ? { redirect: 'error' as const } : {}),
      ...(body === undefined
        ? { method, headers }
        : {
            method,
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
    raw = await response.text();
  } catch {
    throw new NetworkError();
  } finally {
    signal?.removeEventListener('abort', abort);
    if (interrupt) timeout.removeEventListener('abort', abort);
  }
  if (before !== generation) throw new ApiError(401, 'unauthorized');
  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : undefined;
  } catch {
    throw new ApiError(response.status, 'internal');
  }
  if (!response.ok) {
    const err = ApiErrorSchema.safeParse(value);
    // The account was deleted (here or on another device): every screen must drop its data.
    if (err.data?.error === 'account_deleted') {
      globalThis.window?.dispatchEvent(new Event('tf-account-deleted'));
    }
    throw new ApiError(response.status, err.data?.error ?? 'internal', err.data?.retryAfterSec);
  }
  return schema.parse(value);
}

export const api = {
  get: <T>(path: string, schema: z.ZodType<T>, headers?: RequestHeaders) =>
    request(path, schema, undefined, headers),
  post: <T>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    headers?: RequestHeaders,
    signal?: AbortSignal,
  ) => request(path, schema, body, headers, undefined, signal),
  /**
   * Live change notifications. `onLost` fires when the stream drops: the server closes it when
   * the session is revoked or the account deleted, and the browser's retry then fails silently.
   */
  events(onChanged: (lastSeq: number) => void, onLost?: () => void) {
    const stream = new EventSource('/api/sync/events');
    // While offline the browser keeps retrying and fires `error` on every attempt; only a
    // stream it gave up on (401, 5xx) counts as lost.
    if (onLost)
      stream.addEventListener('error', () => {
        if (stream.readyState === EventSource.CLOSED) onLost();
      });
    function handle(e: MessageEvent<string>) {
      const seq = Number(e.data);
      if (Number.isSafeInteger(seq) && seq >= 0) onChanged(seq);
    }
    stream.addEventListener('hello', handle);
    stream.addEventListener('changed', handle);
    return () => stream.close();
  },
};

/** DELETE with a JSON body (kept outside `api`, whose shape test doubles mirror). */
export function apiDelete<T>(path: string, body: unknown, schema: z.ZodType<T>) {
  return request(path, schema, body, undefined, 'DELETE');
}

export function submit(path: string, body: unknown = {}) {
  return api.post(path, body, z.void());
}
