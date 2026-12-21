import type { SyncEventsLike } from '../app.js';

export type SyncEventListener = (lastSeq: number) => void;

export const MAX_SSE_PER_USER = 10;

type ListenerEntry = {
  userId: string;
  cb: SyncEventListener;
  sessionId?: string;
  excludeFromDirectory?: boolean;
  close?: () => void;
};

export class SyncEvents implements SyncEventsLike {
  private readonly listeners = new Map<string, Set<ListenerEntry>>();

  constructor(private readonly maxPerUser = MAX_SSE_PER_USER) {}

  publish(userId: string, lastSeq: number): void {
    const subs = this.listeners.get(userId);
    if (!subs || subs.size === 0) {
      return;
    }

    for (const entry of [...subs]) {
      try {
        entry.cb(lastSeq);
      } catch {
        // Izolează excepția unui abonat față de ceilalți abonați.
      }
    }
  }

  private addEntry(entry: ListenerEntry): () => void {
    let subs = this.listeners.get(entry.userId);
    if (!subs) {
      subs = new Set<ListenerEntry>();
      this.listeners.set(entry.userId, subs);
    }
    subs.add(entry);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      const current = this.listeners.get(entry.userId);
      if (!current) {
        return;
      }
      current.delete(entry);
      if (current.size === 0) {
        this.listeners.delete(entry.userId);
      }
    };
  }

  subscribe(userId: string, cb: SyncEventListener): () => void {
    return this.addEntry({ userId, cb });
  }

  tryConnect(
    userId: string,
    sessionId: string,
    cb: SyncEventListener,
    close: () => void,
    excludeFromDirectory = false,
  ): (() => void) | null {
    const subs = this.listeners.get(userId);
    if (subs) {
      let activeStreams = 0;
      for (const entry of subs) {
        if (entry.sessionId !== undefined) {
          activeStreams += 1;
        }
      }
      if (activeStreams >= this.maxPerUser) {
        return null;
      }
    }
    return this.addEntry({ userId, sessionId, cb, close, excludeFromDirectory });
  }

  /** Count a shared session once, even with multiple browser tabs. */
  connectedSessionIds(): string[] {
    const connected = new Set<string>();
    for (const entries of this.listeners.values()) {
      for (const entry of entries) {
        if (entry.sessionId && !entry.excludeFromDirectory) connected.add(entry.sessionId);
      }
    }
    return [...connected];
  }

  disconnectSession(sessionId: string): void {
    const toClose: ListenerEntry[] = [];
    for (const [userId, subs] of this.listeners.entries()) {
      for (const entry of [...subs]) {
        if (entry.sessionId === sessionId) {
          subs.delete(entry);
          toClose.push(entry);
        }
      }
      if (subs.size === 0) {
        this.listeners.delete(userId);
      }
    }
    for (const entry of toClose) {
      try {
        entry.close?.();
      } catch {
        // Izolează erorile la închiderea stream-ului.
      }
    }
  }

  disconnectUser(userId: string, exceptSessionId?: string): void {
    const subs = this.listeners.get(userId);
    if (!subs || subs.size === 0) {
      return;
    }

    const toClose: ListenerEntry[] = [];
    for (const entry of [...subs]) {
      if (entry.sessionId !== undefined && entry.sessionId !== exceptSessionId) {
        subs.delete(entry);
        toClose.push(entry);
      }
    }
    if (subs.size === 0) {
      this.listeners.delete(userId);
    }

    for (const entry of toClose) {
      try {
        entry.close?.();
      } catch {
        // Izolează erorile la închiderea stream-ului.
      }
    }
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
