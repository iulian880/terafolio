import { ApiErrorSchema, type ErrorCode } from '@dc/shared';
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
): Promise<T> {
  const before = generation;
  const owner = scope();
  if (
    owner &&
    /^\/(?:auth\/(?:me|logout|2fa\/(?!lost\/(?:request|confirm))|unlock|verify-email|device-reset|password)|recovery-code)/.test(
      path,
    )
  ) {
    headers = { 'X-DC-User': owner, ...headers };
  }
  let response: Response;
  let raw: string;
  try {
    response = await fetch('/api' + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
      ...(body === undefined
        ? { headers }
        : {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
    raw = await response.text();
  } catch {
    throw new NetworkError();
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
    throw new ApiError(response.status, err.data?.error ?? 'internal', err.data?.retryAfterSec);
  }
  return schema.parse(value);
}

export const api = {
  get: <T>(path: string, schema: z.ZodType<T>, headers?: RequestHeaders) =>
    request(path, schema, undefined, headers),
  post: <T>(path: string, body: unknown, schema: z.ZodType<T>, headers?: RequestHeaders) =>
    request(path, schema, body, headers),
  events(onChanged: (lastSeq: number) => void) {
    const stream = new EventSource('/api/sync/events');
    function handle(e: MessageEvent<string>) {
      const seq = Number(e.data);
      if (Number.isSafeInteger(seq) && seq >= 0) onChanged(seq);
    }
    stream.addEventListener('hello', handle);
    stream.addEventListener('changed', handle);
    return () => stream.close();
  },
};

export function submit(path: string, body: unknown = {}) {
  return api.post(path, body, z.void());
}
