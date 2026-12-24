import { isSessionEmpty } from '@terafolio/shared';
import type { SessionRecord } from './entities';

// An untouched draft inherits the client's fee. During reconciliation the
// closing device's draft supplies that baseline, even if the fee later changed.
export function canDiscardDraft(session: SessionRecord, initialFee: number | undefined) {
  const { data, conflicts } = session;
  return (
    data.status === 'in_lucru' &&
    !conflicts.length &&
    !data.revisions.length &&
    !data.appointmentId &&
    data.paymentStatus === 'neplatita' &&
    !data.timer &&
    !data.supervision &&
    !data.paymentMethod &&
    data.paymentAmount === initialFee &&
    isSessionEmpty(data)
  );
}
