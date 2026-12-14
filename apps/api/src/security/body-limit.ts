import type { MiddlewareHandler } from 'hono';
import { HttpError } from '../errors.js';

export const MAX_AUTH_BODY_BYTES = 64 * 1024;

export function assertContentLengthLimit(req: Request, maxBytes: number): void {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader === null) {
    return;
  }
  const contentLength = Number(contentLengthHeader);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new HttpError(413, 'payload_too_large');
  }
}

export async function readLimitedBytes(req: Request, maxBytes: number): Promise<Buffer> {
  assertContentLengthLimit(req, maxBytes);

  const stream = req.body;
  if (!stream) {
    return Buffer.alloc(0);
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'payload_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export async function readLimitedText(req: Request, maxBytes: number): Promise<string> {
  const bytes = await readLimitedBytes(req, maxBytes);
  return bytes.toString('utf8');
}

export function limitContentLength(maxBytes: number): MiddlewareHandler {
  return async (c, next) => {
    assertContentLengthLimit(c.req.raw, maxBytes);
    await next();
  };
}
