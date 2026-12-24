import {
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  uuid7,
  type AppointmentData,
  type AppointmentOverride,
  type AppointmentSeries,
  type AppointmentStatus,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { api } from '../api/client';
import {
  selectAppointment,
  selectClient,
  selectProfile,
  selectSession,
  selectSessionsForClient,
  useEntities,
  type AppointmentRecord,
  type EntitiesState,
} from './entities';
import { createSessionRecord } from './numbering';
import { saveQueue } from './save-queue';
import { vault } from './vault';

type PostClient = Pick<typeof api, 'post'>;

/** Both directions matter when sync has only delivered one side of the link. */
export function hasLinkedSession(
  appointment: AppointmentRecord,
  state: EntitiesState = useEntities.getState(),
) {
  const { data, id } = appointment;
  if (data.sessionId || Object.values(data.overrides).some((entry) => entry.sessionId)) return true;
  for (const record of state.records.values()) {
    if (record.kind === 'session' && record.deletedHlc === null && record.data.appointmentId === id)
      return true;
  }
  return false;
}

function assertSessionOwner(
  state: EntitiesState,
  appointmentId: string,
  clientId: string,
  sessionId: string,
) {
  const session = selectSession(state, sessionId);
  if (
    !session ||
    session.deletedHlc !== null ||
    session.data.clientId !== clientId ||
    (session.data.appointmentId && session.data.appointmentId !== appointmentId)
  ) {
    throw Error('appointment-client-mismatch');
  }
}

function assertBookingLinks(state: EntitiesState, appointment: AppointmentRecord) {
  const { id, data } = appointment;
  for (const sessionId of [
    data.sessionId,
    ...Object.values(data.overrides).map((o) => o.sessionId),
  ]) {
    // Missing sessions may be recreated. Existing sessions must always agree.
    if (sessionId && selectSession(state, sessionId))
      assertSessionOwner(state, id, data.clientId, sessionId);
  }
  for (const record of state.records.values()) {
    if (
      record.kind === 'session' &&
      record.deletedHlc === null &&
      record.data.appointmentId === id &&
      record.data.clientId !== data.clientId
    )
      throw Error('appointment-client-mismatch');
  }
}

export interface CreateAppointmentInput {
  clientId: string;
  date: string;
  startTime: string;
  tz?: string;
  durationMin?: number;
  status?: AppointmentStatus;
  note?: string;
  series?: AppointmentSeries | null;
}

export type AppointmentSeriesPatch = Partial<
  Pick<
    AppointmentData,
    | 'clientId'
    | 'date'
    | 'startTime'
    | 'tz'
    | 'durationMin'
    | 'status'
    | 'note'
    | 'series'
    | 'sessionId'
  >
>;

export function createAppointmentRecord(input: CreateAppointmentInput): string {
  if (!vault.isUnlocked()) throw Error('locked');
  const state = useEntities.getState();
  if (!selectClient(state, input.clientId)) {
    throw Error(`Client not found: ${input.clientId}`);
  }
  const durationMin = input.durationMin ?? selectProfile(state).defaultDurationMin;
  const id = uuid7();
  state.create('appointment', id, {
    clientId: input.clientId,
    date: input.date,
    startTime: input.startTime,
    tz: input.tz ?? DEFAULT_APPOINTMENT_TZ,
    durationMin,
    status: input.status ?? 'programata',
    note: input.note ?? '',
    series: input.series ?? null,
    overrides: {},
    sessionId: null,
  });
  return id;
}

export function updateAppointmentSeries(id: string, patch: AppointmentSeriesPatch): void {
  if (!vault.isUnlocked()) throw Error('locked');
  const state = useEntities.getState();
  const appointment = selectAppointment(state, id);
  if (!appointment) {
    throw Error(`Appointment not found: ${id}`);
  }
  if (patch.clientId !== undefined && !selectClient(state, patch.clientId)) {
    throw Error(`Client not found: ${patch.clientId}`);
  }
  const clientId = patch.clientId ?? appointment.data.clientId;
  if (clientId !== appointment.data.clientId && hasLinkedSession(appointment, state)) {
    throw Error('appointment-client-mismatch');
  }
  if (patch.sessionId) assertSessionOwner(state, id, clientId, patch.sessionId);
  state.put('appointment', id, patch);
}

export function updateAppointmentOccurrence(
  id: string,
  originalDate: string,
  patch: Omit<AppointmentOverride, 'hlc' | 'deleted'>,
): void {
  if (!vault.isUnlocked()) throw Error('locked');
  const state = useEntities.getState();
  const prev = selectAppointment(state, id);
  if (!prev) {
    throw Error(`Appointment not found: ${id}`);
  }

  if (patch.sessionId) assertSessionOwner(state, id, prev.data.clientId, patch.sessionId);
  if (prev.data.series === null) {
    const directPatch: Partial<AppointmentData> = {};
    if (patch.status !== undefined) directPatch.status = patch.status;
    if (patch.date !== undefined) directPatch.date = patch.date;
    if (patch.startTime !== undefined) directPatch.startTime = patch.startTime;
    if (patch.durationMin !== undefined) directPatch.durationMin = patch.durationMin;
    if (patch.note !== undefined) directPatch.note = patch.note;
    if (patch.sessionId !== undefined) directPatch.sessionId = patch.sessionId;
    state.put('appointment', id, directPatch);
    return;
  }

  const prevOverride = prev.data.overrides[originalDate];
  if (prevOverride?.deleted) return;
  const nextOverride: AppointmentOverride = {
    ...prevOverride,
    ...patch,
    hlc: vault.hlc.tick(),
  };
  state.put('appointment', id, {
    overrides: {
      ...prev.data.overrides,
      [originalDate]: nextOverride,
    },
  });
}

const announced = (o: ExpandedOccurrence) => o.effectiveDate + ' ' + o.startTime;

/** Was the message for this very day and hour already prepared, on any device? */
export function hasReminder(row: AppointmentRecord | undefined, o: ExpandedOccurrence) {
  return row?.data.reminders?.[o.originalDate] === announced(o);
}

export function markReminder(o: ExpandedOccurrence, today: string): void {
  if (!vault.isUnlocked()) throw Error('locked');
  const state = useEntities.getState();
  const row = selectAppointment(state, o.appointmentId);
  if (!row || hasReminder(row, o)) return;
  const ahead = Object.entries(row.data.reminders ?? {}).filter(([, at]) => at >= today);
  state.put('appointment', row.id, {
    reminders: { ...Object.fromEntries(ahead), [o.originalDate]: announced(o) },
  });
}

export function cancelAppointment(
  id: string,
  scope: 'occurrence' | 'series',
  originalDate?: string,
): void {
  if (!vault.isUnlocked()) throw Error('locked');
  const state = useEntities.getState();
  const prev = selectAppointment(state, id);
  if (!prev) {
    throw Error(`Appointment not found: ${id}`);
  }
  if (scope === 'occurrence' && prev.data.series !== null) {
    if (!originalDate) {
      throw Error('originalDate is required when cancelling a recurring occurrence');
    }
    updateAppointmentOccurrence(id, originalDate, { status: 'anulata' });
    return;
  }
  state.put('appointment', id, { status: 'anulata' });
}

export function deleteAppointmentRecord(id: string): void {
  if (!vault.isUnlocked()) throw Error('locked');
  useEntities.getState().remove('appointment', id);
}

/** A single-date action must never remove a series, even if it changed while the dialog was open. */
export function deleteAppointmentOccurrence(occ: ExpandedOccurrence): boolean {
  if (!vault.isUnlocked()) return false;
  const state = useEntities.getState();
  const row = selectAppointment(state, occ.appointmentId);
  if (!row || row.data.clientId !== occ.clientId || (row.data.series !== null) !== occ.isRecurring)
    return false;
  const day = expandAppointmentOccurrences(row.id, row.data, occ.effectiveDate, occ.effectiveDate);
  if (
    !day.some((item) => item.originalDate === occ.originalDate && item.startTime === occ.startTime)
  )
    return false;
  if (row.data.series === null) {
    deleteAppointmentRecord(row.id);
  } else {
    // The series is expanded lazily. Replace any previous override with a tombstone
    // keyed by the original date, including when this occurrence was rescheduled.
    state.put('appointment', row.id, {
      overrides: {
        ...row.data.overrides,
        [occ.originalDate]: { deleted: true, hlc: vault.hlc.tick() },
      },
    });
  }
  return true;
}

export async function markAttendanceAndOpenProtocol(
  occ: Pick<
    ExpandedOccurrence,
    'appointmentId' | 'clientId' | 'originalDate' | 'effectiveDate' | 'isRecurring' | 'sessionId'
  >,
  opts?: { isActive?: () => boolean },
  apiClient: PostClient = api,
): Promise<string> {
  if (!vault.isUnlocked()) throw Error('locked');
  if (opts?.isActive && !opts.isActive()) throw Error('expired');
  const epoch = vault.epoch;
  const isStillActive = () =>
    vault.isUnlocked() && vault.epoch === epoch && (!opts?.isActive || opts.isActive());

  const state = useEntities.getState();
  const appt = selectAppointment(state, occ.appointmentId);
  if (!appt) {
    throw Error(`Appointment not found: ${occ.appointmentId}`);
  }

  const isRecurring = appt.data.series !== null;
  assertBookingLinks(state, appt);
  if (
    appt.data.clientId !== occ.clientId ||
    isRecurring !== occ.isRecurring ||
    selectClient(state, occ.clientId)?.deletedHlc !== null
  )
    throw Error('appointment-client-mismatch');
  if (isRecurring && appt.data.overrides[occ.originalDate]?.deleted) throw Error('deleted');
  const storedSessionId = isRecurring
    ? (appt.data.overrides[occ.originalDate]?.sessionId ?? null)
    : appt.data.sessionId;
  const candidateSessionId = storedSessionId ?? occ.sessionId;

  // Recheck identity after awaiting a counter allocation or a write. A synced
  // reassignment must never link, or navigate to, a different client's record.
  function currentBooking() {
    const live = useEntities.getState();
    const row = selectAppointment(live, occ.appointmentId);
    if (
      !row ||
      row.data.clientId !== occ.clientId ||
      selectClient(live, occ.clientId)?.deletedHlc !== null ||
      (row.data.series !== null) !== isRecurring
    )
      throw Error('appointment-client-mismatch');
    assertBookingLinks(live, row);
    const exception = isRecurring ? row.data.overrides[occ.originalDate] : undefined;
    if (exception?.deleted) throw Error('deleted');
    return isRecurring ? (exception?.sessionId ?? null) : row.data.sessionId;
  }

  function assertLinked(id: string) {
    if (currentBooking() !== id) throw Error('appointment-client-mismatch');
    assertSessionOwner(useEntities.getState(), occ.appointmentId, occ.clientId, id);
  }

  let existing = candidateSessionId ? selectSession(state, candidateSessionId) : undefined;
  if (!existing && !isRecurring) {
    existing = selectSessionsForClient(state, occ.clientId).find(
      (s) => s.data.appointmentId === occ.appointmentId,
    );
  }

  if (existing) {
    assertSessionOwner(state, occ.appointmentId, occ.clientId, existing.id);
    let modified = false;
    if (isRecurring) {
      const currentOverride = appt.data.overrides[occ.originalDate];
      const currentStatus = currentOverride?.status ?? appt.data.status;
      const currentSessionId = currentOverride?.sessionId ?? null;
      if (currentStatus !== 'efectuata' || currentSessionId !== existing.id) {
        updateAppointmentOccurrence(occ.appointmentId, occ.originalDate, {
          status: 'efectuata',
          sessionId: existing.id,
        });
        modified = true;
      }
    } else if (appt.data.status !== 'efectuata' || appt.data.sessionId !== existing.id) {
      useEntities.getState().put('appointment', occ.appointmentId, {
        status: 'efectuata',
        sessionId: existing.id,
      });
      modified = true;
    }
    if (modified) {
      await saveQueue.flush();
      if (!isStillActive()) throw Error('expired');
    }
    assertLinked(existing.id);
    return existing.id;
  }

  const newSessionId = await createSessionRecord(
    occ.clientId,
    {
      date: occ.effectiveDate,
      appointmentId: occ.appointmentId,
      durationMin: isRecurring
        ? (appt.data.overrides[occ.originalDate]?.durationMin ?? appt.data.durationMin)
        : appt.data.durationMin,
      isActive: () => isStillActive() && currentBooking() === storedSessionId,
    },
    apiClient,
  );

  if (!isStillActive()) throw Error('expired');
  if (currentBooking() !== storedSessionId) throw Error('expired');
  updateAppointmentOccurrence(occ.appointmentId, occ.originalDate, {
    status: 'efectuata',
    sessionId: newSessionId,
  });

  await saveQueue.flush();
  if (!isStillActive()) throw Error('expired');
  assertLinked(newSessionId);
  return newSessionId;
}
