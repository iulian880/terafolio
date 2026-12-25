import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  b64u,
  CounterEnsureBody,
  CounterReleaseBody,
  MAX_DOCUMENT_BYTES,
  PullQuery,
  PushBody,
  type CounterName,
  type PullRecord,
  type PushResult,
} from '@terafolio/shared';
import type { z } from 'zod';
import { NetworkError, type api } from '../src/api/client';

export interface StoredFakeBlob {
  iv: Uint8Array;
  ciphertext: Uint8Array;
  size: number;
  /** ms since epoch; lets tests age a blob for orphan reconciliation. */
  createdAt?: number;
  /** Value of the X-Terafolio-Blob-Kind header on the last PUT. */
  kind?: string;
}

function getHeader(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      if (k.toLowerCase() === target) return v;
    }
    return undefined;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function bodyToBytes(body: BodyInit | null | undefined): Uint8Array {
  if (!body) return new Uint8Array(0);
  if (body instanceof Uint8Array) return new Uint8Array(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  }
  if (typeof body === 'string') return new TextEncoder().encode(body);
  throw Error('Unsupported FakeServer body type');
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

type Client = typeof api;
export class FakeServer implements Client {
  records = new Map<string, PullRecord>();
  grants = new Map<string, string>();
  counters = new Map<string, number>();
  blobs = new Map<string, StoredFakeBlob>();
  blobQuotaBytes = ACCOUNT_BLOB_QUOTA_BYTES;
  lastSeq = 0;
  pageSize = 500;
  offline = false;
  pulls: number[] = [];
  pushes: number[] = [];
  subscribers = new Set<(seq: number) => void>();
  beforePush?: () => Promise<void>;
  afterPush?: () => Promise<void>;
  afterPull?: () => Promise<void>;

  lostSubscribers = new Set<() => void>();

  events(callback: (seq: number) => void, onLost?: () => void) {
    this.subscribers.add(callback);
    if (onLost) this.lostSubscribers.add(onLost);
    return () => {
      this.subscribers.delete(callback);
      if (onLost) this.lostSubscribers.delete(onLost);
    };
  }

  private counterKey(headers: Record<string, string> | undefined, name: CounterName): string {
    const user = headers?.['X-Terafolio-User'] ?? 'default';
    return `${user}:${name}`;
  }

  private ensure(key: string, body: unknown): { value: number } {
    const { atLeast } = CounterEnsureBody.parse(body);
    const current = this.counters.get(key) ?? 0;
    if (current < atLeast) {
      this.counters.set(key, atLeast);
      this.grants.delete(key);
    }
    return { value: Math.max(current, atLeast) };
  }

  private userUsedBlobBytes(user: string): number {
    const prefix = `${user}:`;
    let total = 0;
    for (const [key, blob] of this.blobs) {
      if (key.startsWith(prefix)) total += blob.size;
    }
    return total;
  }

  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (this.offline) throw new TypeError('Failed to fetch');
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl, 'https://test.local');
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.startsWith('/api/') ? url.pathname.slice(4) : url.pathname;
    const user = getHeader(init?.headers, 'X-Terafolio-User') ?? 'default';

    const ensureMatch = /^\/counters\/(client|protocol|receipt)\/ensure$/.exec(path);
    if (method === 'POST' && ensureMatch) {
      const key = this.counterKey({ 'X-Terafolio-User': user }, ensureMatch[1] as CounterName);
      return jsonResponse(this.ensure(key, JSON.parse(String(init?.body ?? '{}'))), 200);
    }

    if (method === 'GET' && path === '/blobs/quota') {
      return jsonResponse(
        { usedBytes: this.userUsedBlobBytes(user), quotaBytes: this.blobQuotaBytes },
        200,
      );
    }

    if (method === 'GET' && path === '/blobs') {
      const prefix = `${user}:`;
      const blobs = [...this.blobs]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, blob]) => ({
          id: key.slice(prefix.length),
          size: blob.size,
          createdAt: new Date(blob.createdAt ?? Date.now()).toISOString(),
        }));
      return jsonResponse({ blobs }, 200);
    }

    const blobMatch = /^\/blobs\/([^/]+)$/.exec(path);
    if (blobMatch) {
      const blobId = decodeURIComponent(blobMatch[1] ?? '');
      const key = `${user}:${blobId}`;

      if (method === 'PUT') {
        const ivHeader = getHeader(init?.headers, 'X-Terafolio-Blob-IV');
        if (!ivHeader) return jsonResponse({ error: 'invalid_iv' }, 400);
        let iv: Uint8Array;
        try {
          iv = b64u.decode(ivHeader);
        } catch {
          return jsonResponse({ error: 'invalid_iv' }, 400);
        }
        if (iv.byteLength !== 12) return jsonResponse({ error: 'invalid_iv' }, 400);

        const ciphertext = bodyToBytes(init?.body);
        if (ciphertext.byteLength > MAX_DOCUMENT_BYTES + 16) {
          return jsonResponse({ error: 'payload_too_large' }, 413);
        }
        if (ciphertext.byteLength < 17) {
          return jsonResponse({ error: 'invalid_input' }, 400);
        }

        const prevSize = this.blobs.get(key)?.size ?? 0;
        const nextUsed = this.userUsedBlobBytes(user) - prevSize + ciphertext.byteLength;
        if (nextUsed > this.blobQuotaBytes) {
          return jsonResponse({ error: 'quota_exceeded' }, 413);
        }

        const kind = getHeader(init?.headers, 'X-Terafolio-Blob-Kind');
        this.blobs.set(key, {
          iv: new Uint8Array(iv),
          ciphertext,
          size: ciphertext.byteLength,
          createdAt: Date.now(),
          ...(kind ? { kind } : {}),
        });
        return jsonResponse(
          {
            id: blobId,
            size: ciphertext.byteLength,
            usedBytes: nextUsed,
            quotaBytes: this.blobQuotaBytes,
          },
          200,
        );
      }

      if (method === 'GET') {
        const stored = this.blobs.get(key);
        if (!stored) return jsonResponse({ error: 'not_found' }, 404);
        return new Response(new Uint8Array(stored.ciphertext), {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(stored.size),
            'X-Terafolio-Blob-IV': b64u.encode(stored.iv),
            'Cache-Control': 'no-store',
          },
        });
      }

      if (method === 'DELETE') {
        this.blobs.delete(key);
        return new Response(null, { status: 204 });
      }
    }

    return jsonResponse({ error: 'not_found' }, 404);
  }

  async get<T>(path: string, schema: z.ZodType<T>, headers?: Record<string, string>) {
    if (this.offline) throw new NetworkError();
    const url = new URL(path, 'https://test.local');
    if (url.pathname === '/blobs/quota') {
      const user = headers?.['X-Terafolio-User'] ?? 'default';
      return schema.parse({
        usedBytes: this.userUsedBlobBytes(user),
        quotaBytes: this.blobQuotaBytes,
      });
    }
    if (url.pathname !== '/sync/pull') throw Error('route');
    const { since, limit } = PullQuery.parse(Object.fromEntries(url.searchParams));
    this.pulls.push(since);
    const rows = [...this.records.values()]
      .filter((r) => r.seq > since)
      .sort((a, b) => a.seq - b.seq);
    const records = rows.slice(0, Math.min(this.pageSize, limit));
    await this.afterPull?.();
    return schema.parse({
      records,
      lastSeq: records.at(-1)?.seq ?? since,
      hasMore: rows.length > records.length,
    });
  }

  async post<T>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    headers?: Record<string, string>,
  ) {
    if (this.offline) throw new NetworkError();
    if (path === '/counters/client/next' || path === '/counters/protocol/next') {
      const name: CounterName = path === '/counters/client/next' ? 'client' : 'protocol';
      const key = this.counterKey(headers, name);
      const value = (this.counters.get(key) ?? 0) + 1;
      this.counters.set(key, value);
      if (name === 'client') return schema.parse({ value });
      const allocationId = crypto.randomUUID();
      this.grants.set(key, allocationId);
      return schema.parse({ value, allocationId });
    }
    if (path === '/counters/client/ensure' || path === '/counters/protocol/ensure') {
      const name: CounterName = path === '/counters/client/ensure' ? 'client' : 'protocol';
      return schema.parse(this.ensure(this.counterKey(headers, name), body));
    }
    if (path === '/counters/protocol/release') {
      const { value, allocationId } = CounterReleaseBody.parse(body);
      const key = this.counterKey(headers, 'protocol');
      const current = this.counters.get(key) ?? 0;
      if (current === value && this.grants.get(key) === allocationId) {
        this.grants.delete(key);
        const next = current - 1;
        this.counters.set(key, next);
        return schema.parse({ released: true, value: next });
      }
      return schema.parse({ released: false, value: current });
    }
    if (path !== '/sync/push') throw Error('route');
    const { changes } = PushBody.parse(body);
    this.pushes.push(changes.length);
    await this.beforePush?.();
    const results = changes.map(({ id, baseSeq, deleted, envelope }): PushResult => {
      const current = this.records.get(id) ?? { seq: 0, deleted: true, envelope: null };
      if (current.seq !== baseSeq) return { status: 'conflict', id, current };
      const seq = ++this.lastSeq;
      this.records.set(id, { id, seq, deleted, envelope });
      return { id, status: 'ok', seq };
    });
    if (results.some((r) => r.status === 'ok')) for (const fn of this.subscribers) fn(this.lastSeq);
    await this.afterPush?.();
    return schema.parse({ results });
  }
}
