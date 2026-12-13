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

type RequestHeaders = Record<string, string>;

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  headers?: RequestHeaders,
): Promise<T> {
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
