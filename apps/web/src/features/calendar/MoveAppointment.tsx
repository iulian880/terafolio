import { useMemo, useState } from 'react';
import {
  expandAppointmentOccurrences,
  IsoDateSchema,
  LocalTimeSchema,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { updateAppointmentOccurrence } from '../../local/appointments';
import {
  selectAppointment,
  selectAppointments,
  selectClient,
  selectProfile,
  useEntities,
  type ClientRecord,
  type EntitiesState,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { fmtDate, t } from '../../text/ro';
import { Button, Sheet, TextField, toast } from '../../ui';
import { AppointmentClient } from './AppointmentCard';
import { AppointmentTimes } from './AppointmentTimes';
import { calendarNow, checkAvailability } from './availability';

export function canMove(occ: ExpandedOccurrence) {
  return !occ.sessionId && (occ.status === 'programata' || occ.status === 'confirmata');
}

function isCurrent(state: EntitiesState, occ: ExpandedOccurrence) {
  const row = selectAppointment(state, occ.appointmentId);
  if (!row || selectClient(state, occ.clientId)?.deletedHlc !== null) return false;
  return expandAppointmentOccurrences(row.id, row.data, occ.effectiveDate, occ.effectiveDate).some(
    (item) =>
      item.clientId === occ.clientId &&
      item.originalDate === occ.originalDate &&
      item.startTime === occ.startTime &&
      item.status === occ.status &&
      item.durationMin === occ.durationMin &&
      item.isRecurring === occ.isRecurring &&
      canMove(item),
  );
}

export function MoveAppointment({
  occ,
  client,
  target,
  close,
  moved,
}: {
  occ: ExpandedOccurrence;
  client?: ClientRecord;
  target: string;
  close: () => void;
  moved: (day: string) => void;
}) {
  const [epoch] = useState(vault.epoch);
  const records = useEntities((s) => s.records);
  const [date, setDate] = useState(target);
  const [time, setTime] = useState(occ.startTime);
  const [now] = useState(() => calendarNow());
  const validDate = IsoDateSchema.safeParse(date).success;
  const validTime = LocalTimeSchema.safeParse(time).success;
  const stale = !isCurrent({ records }, occ);
  const changed = date !== occ.effectiveDate || time !== occ.startTime;
  const result = useMemo(() => {
    if (!validDate || !validTime || stale) return null;
    return checkAvailability(
      { date, startTime: time, durationMin: occ.durationMin, status: occ.status, series: null },
      selectAppointments({ records }).filter(
        (a) => selectClient({ records }, a.data.clientId)?.deletedHlc === null,
      ),
      { id: occ.appointmentId, originalDate: occ.isRecurring ? occ.originalDate : undefined },
      date === now.day ? now.minute : 0,
      selectProfile({ records }).calendar,
    );
  }, [date, time, now, occ, records, validDate, validTime, stale]);
  function confirm() {
    if (!changed || !validDate || !validTime || epoch !== vault.epoch || !vault.isUnlocked())
      return;
    if (!isCurrent(useEntities.getState(), occ)) {
      toast(t.calendar.toasts.changed, { tone: 'warning' });
      close();
      return;
    }
    // Patch only changed fields. A date-only move should still follow the series time.
    updateAppointmentOccurrence(occ.appointmentId, occ.originalDate, {
      ...(date !== occ.effectiveDate ? { date } : {}),
      ...(time !== occ.startTime ? { startTime: time } : {}),
    });
    moved(date);
    toast('Programarea a fost mutată.', { tone: 'success' });
    close();
  }
  return (
    <Sheet
      isOpen
      title="Mută programarea"
      onOpenChange={close}
      footer={
        <>
          <Button onPress={close}>{t.common.cancel}</Button>
          <Button
            variant="primary"
            isDisabled={stale || !validDate || !validTime || !changed}
            onPress={confirm}
          >
            Confirmă mutarea
          </Button>
        </>
      }
    >
      <div className="tf-schedule">
        {client && <AppointmentClient client={client} />}
        <p className="muted">
          Programarea inițială · {fmtDate(occ.effectiveDate)}, {occ.startTime}–{occ.endTime}.
          {occ.isRecurring && ' Celelalte date din serie rămân neschimbate.'}
        </p>
        {stale ? (
          <p role="alert">{t.calendar.toasts.changed}</p>
        ) : (
          <>
            <div className="tf-planner-fields">
              <TextField
                type="date"
                label="Noua dată"
                value={date}
                onChange={setDate}
                errorMessage={validDate ? undefined : t.calendar.validation.dateInvalid}
              />
              <TextField
                type="time"
                label="Noua oră"
                value={time}
                onChange={setTime}
                errorMessage={validTime ? undefined : t.calendar.validation.timeInvalid}
              />
            </div>
            <AppointmentTimes result={result} onChoose={setTime} />
          </>
        )}
      </div>
    </Sheet>
  );
}
