import { useMemo } from 'react';
import { create } from 'zustand';
import { hasRiskSignal, PortalReplies, SCALE_FORMS } from '@terafolio/shared';
import { api, ApiError } from '../../api/client';
import { selectClient, useEntities, type EntitiesState } from '../../local/entities';
import { vault } from '../../local/vault';
import { useSyncStatus } from '../../sync/status';
import { fmtCount, listed } from '../../text/ro';
import { toast } from '../../ui';
import type { PatientReply } from './model';
import { getPortal, type OwnerInfo } from './owner';

/** A patient's reply. Its text is decrypted on this device only and dropped when the vault locks. */
export interface WaitingReply {
  recordId: string;
  /** Names the reply: every new one is encrypted with a new IV. */
  iv: string;
  expiresAt: string;
  /** What this device decrypted, once the reply was opened. */
  info?: OwnerInfo;
}
export const replyOf = ({ info }: WaitingReply) => info?.access?.session.reply;
/** Answers about suicide or self-harm, on any questionnaire. Nothing else may come before them. */
export const risksOf = (item: WaitingReply) => replyOf(item)?.scales?.filter(hasRiskSignal) ?? [];
export const hasRisk = (item: WaitingReply) => risksOf(item).length > 0;

export const useInbox = create<{ items: WaitingReply[] }>(() => ({ items: [] }));
vault.onLock(() => useInbox.setState({ items: [] }));

/** Whatever part of the app reads a portal, the first screen shows the same reply. */
export function remember(recordId: string, info: OwnerInfo | null) {
  const iv = info?.wire.reply?.iv;
  useInbox.setState(({ items }) => {
    const others = items.filter((item) => item.recordId !== recordId);
    return {
      items:
        info && iv ? [...others, { recordId, iv, expiresAt: info.wire.expiresAt, info }] : others,
    };
  });
}

function waits(state: EntitiesState, { recordId, iv }: Pick<WaitingReply, 'recordId' | 'iv'>) {
  const client = selectClient(state, recordId);
  return !!client && client.deletedHlc === null && client.data.seenReply !== iv;
}

/** Asks which dossiers hold a reply, then opens only those not opened or put away before. */
export async function checkInbox(isLive = () => true) {
  const { epoch, userId } = vault;
  const active = () => isLive() && vault.isUnlocked() && vault.epoch === epoch;
  if (!userId || !active()) return;
  try {
    const { replies } = await api.get('/portal/replies', PortalReplies, {
      'X-Terafolio-User': userId,
    });
    if (!active()) return;
    const known = new Map(useInbox.getState().items.map((item) => [item.iv, item]));
    const items: WaitingReply[] = replies
      .filter((row) => waits(useEntities.getState(), row))
      .map((row) => known.get(row.iv) ?? row);
    useInbox.setState({ items });
    for (const { recordId, info } of items) {
      if (info) continue;
      try {
        const opened = await getPortal(recordId, active);
        if (!active()) return;
        remember(recordId, opened);
      } catch (error) {
        // The dossier or its invitation is gone. Anything else also stops the next ones.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        if (active()) remember(recordId, null);
      }
    }
  } catch {
    // Offline or busy: what is already on screen stays until the next check.
  }
}

const MIN_GAP = 15_000;
/** Follows the sync, which already runs every minute, on focus and when the server calls. */
export function startInbox() {
  const { epoch } = vault;
  let live = true;
  let busy = false;
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => live && vault.isUnlocked() && vault.epoch === epoch;
  function tick() {
    if (!active() || timer !== undefined) return;
    const wait = busy ? MIN_GAP : Math.min(MIN_GAP, last + MIN_GAP - Date.now());
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        tick();
      }, wait);
      return;
    }
    busy = true;
    last = Date.now();
    void checkInbox(active).finally(() => {
      busy = false;
    });
  }
  const off = useSyncStatus.subscribe((next, previous) => {
    if (previous.state === 'syncing' && (next.state === 'idle' || next.state === 'error')) tick();
  });
  if (useSyncStatus.getState().lastSyncAt) tick();
  return () => {
    live = false;
    clearTimeout(timer);
    off();
  };
}

const riskThenLatest = (a: WaitingReply, b: WaitingReply) =>
  Number(hasRisk(b)) - Number(hasRisk(a)) ||
  (replyOf(b)?.sentAt ?? '').localeCompare(replyOf(a)?.sentAt ?? '');

/** Replies nobody has put away yet, on any device. */
export function useWaitingReplies() {
  const items = useInbox((state) => state.items);
  const records = useEntities((state) => state.records);
  return useMemo(
    () => items.filter((item) => waits({ records }, item)).sort(riskThenLatest),
    [items, records],
  );
}

/** What the reply is about, never what the patient wrote. */
export function describeReply(item: WaitingReply) {
  const reply = replyOf(item);
  if (!reply) return item.info ? 'Răspunsul nu a putut fi deschis' : 'Răspuns nou';
  const count = (status: PatientReply['answers'][number]['status']) =>
    reply.answers.filter((answer) => answer.status === status).length;
  const visits = (n: number, one: string, more: string) =>
    n && (n === 1 ? one : more + ' ' + fmtCount(n, 'programare', 'programări'));
  const scales = reply.scales?.map(({ scale }) => SCALE_FORMS[scale].name) ?? [];
  const text = [
    scales.length && listed(scales) + (scales.length === 1 ? ' completat' : ' completate'),
    visits(count('reschedule'), 'cere altă dată', 'cere altă dată pentru'),
    reply.request && 'cere o programare',
    visits(count('cancel'), 'cere anularea programării', 'cere anularea pentru'),
    visits(count('confirmed'), 'confirmă programarea', 'confirmă'),
    reply.work && 'fișă completată',
    reply.note && 'mesaj',
  ]
    .filter(Boolean)
    .join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Takes the reply off the first screen of every device. Returns what was marked before it. */
export function markRead(recordId: string, iv: string) {
  const state = useEntities.getState();
  if (!vault.isUnlocked() || !waits(state, { recordId, iv })) return undefined;
  const previous = selectClient(state, recordId)?.data.seenReply ?? '';
  state.put('client', recordId, { seenReply: iv });
  return previous;
}

export function putAway(recordId: string, iv: string) {
  const { epoch } = vault;
  const previous = markRead(recordId, iv);
  if (previous === undefined) return;
  toast('Răspuns citit. Rămâne în dosar, la „Portal pacient”.', {
    tone: 'success',
    durationMs: 8000,
    action: {
      label: 'Anulează',
      onClick: () => {
        const state = useEntities.getState();
        if (!vault.isUnlocked() || vault.epoch !== epoch) return;
        // A newer reply may have been read in the meantime.
        if (selectClient(state, recordId)?.data.seenReply === iv)
          state.put('client', recordId, { seenReply: previous });
      },
    },
  });
}
