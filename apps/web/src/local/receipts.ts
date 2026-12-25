import {
  PROFILE_ID,
  uuid7,
  type PaymentMethod,
  type PaymentStatus,
  type ProfileData,
  type ReceiptData,
} from '@terafolio/shared';
import { api } from '../api/client';
import {
  selectProfile,
  selectReceipts,
  selectSession,
  useEntities,
  type EntitiesState,
  type ReceiptRecord,
} from './entities';
import { nextNumber, todayIsoDate } from './numbering';
import { saveQueue } from './save-queue';
import { vault } from './vault';

export const DEFAULT_SERIES = 'TF';

/** What the practice prints on a receipt, or the details that are still missing. */
export function receiptIssuer(profile: ProfileData) {
  const cashier = profile.therapistName.trim();
  const issuer: ReceiptData['issuer'] = {
    name: profile.practiceName.trim() || cashier,
    taxId: profile.practiceTaxId?.trim() ?? '',
    address: profile.practiceAddress?.trim() ?? '',
    licence: profile.practiceLicence?.trim() ?? '',
    cashier,
  };
  const missing = (['name', 'taxId', 'address'] as const).filter((key) => !issuer[key]);
  return { issuer, missing };
}

/** The receipt that stands for a session. A cancelled one no longer counts. */
export const activeReceipt = (receipts: readonly ReceiptRecord[], sessionId: string) =>
  receipts.find(({ data }) => data.sessionId === sessionId && !data.cancelledOn);

/** Two devices may still issue at the very same moment; both numbers are real, one is too many. */
export const isDuplicate = (receipts: readonly ReceiptRecord[], { id, data }: ReceiptRecord) =>
  !data.cancelledOn &&
  receipts.some(
    (other) =>
      other.id !== id && other.data.sessionId === data.sessionId && !other.data.cancelledOn,
  );

export function matchesPayment(
  { amount }: ReceiptData,
  payment?: {
    paymentStatus: PaymentStatus;
    paymentMethod: PaymentMethod | null;
    paymentAmount: number;
  },
) {
  return (
    payment?.paymentStatus === 'platita' &&
    payment.paymentMethod === 'cash' &&
    payment.paymentAmount === amount
  );
}

/** A number is taken on the server first. If the app closes before saving, it stays unused. */
export function unusedNumbers(receipts: readonly ReceiptRecord[]): number[] {
  const used = new Set(receipts.map(({ data }) => data.number));
  const out: number[] = [];
  const last = Math.max(0, ...used);
  for (let n = 1; n < last && out.length < 50; n++) if (!used.has(n)) out.push(n);
  return out;
}

function payable(state: EntitiesState, sessionId: string, amount: number) {
  const session = selectSession(state, sessionId);
  if (
    !session ||
    session.data.paymentStatus !== 'platita' ||
    session.data.paymentMethod !== 'cash' ||
    session.data.paymentAmount !== amount ||
    activeReceipt(selectReceipts(state), sessionId)
  )
    throw Error('stale');
  return session.data;
}

const issuing = new Set<string>();
/** Needs a connection: only the server knows the next number across all devices. */
export async function issueReceipt(
  input: Pick<ReceiptData, 'series' | 'payer' | 'purpose' | 'amount' | 'sessionId'>,
  apiClient: Pick<typeof api, 'post'> = api,
): Promise<string> {
  if (!vault.isUnlocked()) throw Error('locked');
  const { epoch } = vault;
  if (issuing.has(input.sessionId)) throw Error('stale');
  issuing.add(input.sessionId);
  try {
    payable(useEntities.getState(), input.sessionId, input.amount);
    // Another device may have issued it already: bring its changes first, then look again.
    await saveQueue.syncNow();
    if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('locked');
    const state = useEntities.getState();
    const { clientId } = payable(state, input.sessionId, input.amount);
    const { issuer, missing } = receiptIssuer(selectProfile(state));
    if (missing.length) throw Error('stale');
    const { value } = await nextNumber(
      'receipt',
      () => selectReceipts(useEntities.getState()).map(({ data }) => data.number),
      apiClient,
      vault.userId ? { 'X-Terafolio-User': vault.userId } : undefined,
    );
    if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('locked');
    const id = uuid7();
    const store = useEntities.getState();
    store.create('receipt', id, {
      ...input,
      payer: input.payer.trim(),
      purpose: input.purpose.trim(),
      number: value,
      date: todayIsoDate(),
      issuer,
      clientId,
      cancelledOn: null,
    });
    if (selectProfile(store).receiptSeries !== input.series)
      store.put('profile', PROFILE_ID, { receiptSeries: input.series });
    await saveQueue.flush();
    return id;
  } finally {
    issuing.delete(input.sessionId);
  }
}

/** Never deleted: the number stays in the register, marked as cancelled. */
export function cancelReceipt(id: string) {
  const store = useEntities.getState();
  const record = store.records.get(id);
  if (record?.kind !== 'receipt' || record.data.cancelledOn) return;
  store.put('receipt', id, { cancelledOn: todayIsoDate() });
}
