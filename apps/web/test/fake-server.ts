import {
  CounterReleaseBody,
  PullQuery,
  PushBody,
  type CounterName,
  type PullRecord,
  type PushResult,
} from '@dc/shared';
import type { z } from 'zod';
import { NetworkError, type api } from '../src/api/client';

type Client = typeof api;
export class FakeServer implements Client {
  records = new Map<string, PullRecord>();
  grants = new Map<string, string>();
  counters = new Map<string, number>();
  lastSeq = 0;
  pageSize = 500;
  offline = false;
  pulls: number[] = [];
  pushes: number[] = [];
  subscribers = new Set<(seq: number) => void>();
  beforePush?: () => Promise<void>;
  afterPush?: () => Promise<void>;
  afterPull?: () => Promise<void>;

  events(callback: (seq: number) => void) {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  private counterKey(headers: Record<string, string> | undefined, name: CounterName): string {
    const user = headers?.['X-DC-User'] ?? 'default';
    return `${user}:${name}`;
  }

  async get<T>(path: string, schema: z.ZodType<T>) {
    if (this.offline) throw new NetworkError();
    const url = new URL(path, 'https://test.local');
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
