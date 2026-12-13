import type { SyncEventsLike } from '../app.js';

export type SyncEventListener = (lastSeq: number) => void;

export class SyncEvents implements SyncEventsLike {
  private readonly listeners = new Map<string, Set<SyncEventListener>>();

  publish(userId: string, lastSeq: number): void {
    const subs = this.listeners.get(userId);
    if (!subs || subs.size === 0) {
      return;
    }

    for (const cb of [...subs]) {
      try {
        cb(lastSeq);
      } catch {
        // Izolează excepția unui abonat față de ceilalți abonați.
      }
    }
  }

  subscribe(userId: string, cb: SyncEventListener): () => void {
    let subs = this.listeners.get(userId);
    if (!subs) {
      subs = new Set<SyncEventListener>();
      this.listeners.set(userId, subs);
    }
    subs.add(cb);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      const current = this.listeners.get(userId);
      if (!current) {
        return;
      }
      current.delete(cb);
      if (current.size === 0) {
        this.listeners.delete(userId);
      }
    };
  }

  listenerCount(userId?: string): number {
    if (userId !== undefined) {
      return this.listeners.get(userId)?.size ?? 0;
    }
    let total = 0;
    for (const subs of this.listeners.values()) {
      total += subs.size;
    }
    return total;
  }
}
