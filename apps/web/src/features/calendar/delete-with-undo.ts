import type { ExpandedOccurrence } from '@terafolio/shared';
import { deleteAppointmentOccurrence, deleteAppointmentRecord } from '../../local/appointments';
import { selectAppointment, selectClient, useEntities } from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { dismissToast, toast } from '../../ui';

const undoMs = 8000;

/** Undo only while the deletion is still local. Recurring tombstones are permanent after sync. */
export function deleteWithUndo(occ: ExpandedOccurrence, entireSeries = false) {
  const { appointmentId: id, originalDate, clientId } = occ;
  const epoch = vault.epoch;
  const before = selectAppointment(useEntities.getState(), id);
  const changed = () => {
    toast(t.calendar.toasts.changed, { tone: 'warning' });
  };
  if (!vault.isUnlocked()) return;
  if (!before || before.data.clientId !== clientId) return changed();
  if (entireSeries) {
    if (!occ.isRecurring || !before.data.series) return changed();
    deleteAppointmentRecord(id);
  } else if (!deleteAppointmentOccurrence(occ)) {
    return changed();
  }
  const singleDate = occ.isRecurring && !entireSeries;
  const deleted = selectAppointment(useEntities.getState(), id)?.data.overrides[originalDate];

  function undo() {
    if (!claim() || !vault.isUnlocked() || epoch !== vault.epoch || !before) return;
    const state = useEntities.getState();
    if (!selectClient(state, clientId)) return changed();
    if (singleDate) {
      const live = selectAppointment(state, id);
      if (
        !live ||
        !live.data.series ||
        live.data.clientId !== clientId ||
        !deleted?.deleted ||
        live.data.overrides[originalDate]?.hlc !== deleted.hlc
      )
        return changed();
      const overrides = Object.fromEntries(
        Object.entries(live.data.overrides).filter(([date]) => date !== originalDate),
      );
      const previous = before.data.overrides[originalDate];
      if (previous) overrides[originalDate] = previous;
      state.put('appointment', id, { overrides });
    } else {
      if (state.records.has(id)) return changed();
      // Reuse the exact pre-delete payload, preserving links, clocks and conflicts.
      saveQueue.schedule(before);
      useEntities.setState({ records: new Map(state.records).set(id, before) });
    }
    toast(entireSeries ? 'Seria a fost restabilită.' : 'Programarea a fost restabilită.', {
      tone: 'success',
    });
  }

  const message = entireSeries ? t.calendar.toasts.seriesDeleted : t.calendar.toasts.deleted;
  const notice = toast(message, {
    tone: 'success',
    durationMs: 0,
    action: { label: 'Anulează', onClick: undo },
  });
  const claim = saveQueue.deferAppointmentDeletion(id, undoMs, () => dismissToast(notice));
}
