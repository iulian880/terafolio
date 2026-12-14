import { create } from 'zustand';

interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error';
  pending: number;
  lastSyncAt: number | null;
  error?: string;
  oversized?: boolean;
}

export const useSyncStatus = create<SyncStatus>(() => ({
  state: 'idle',
  pending: 0,
  lastSyncAt: null,
}));
