import { create } from 'zustand';
import type { ClientRecord } from '../local/entities';
import { adoptKey } from '../local/legacy-keys';

// Screen preference only. The encrypted records and exports are never rewritten.
const key = 'terafolio.hide-names';
adoptKey('sessionStorage', 'dc.hide-names', key);
function initial() {
  try {
    return sessionStorage.getItem(key) === 'yes';
  } catch {
    return false;
  }
}
export const useNamesHidden = create<boolean>(() => initial());
export function toggleNames() {
  const next = !useNamesHidden.getState();
  useNamesHidden.setState(next);
  try {
    sessionStorage.setItem(key, next ? 'yes' : 'no');
  } catch {
    /* Memory only in private browsing. */
  }
}
export function visibleClient(client: ClientRecord, hidden: boolean): ClientRecord {
  if (!hidden || !client.data.displayName) return client;
  return { ...client, data: { ...client.data, displayName: '' } };
}
