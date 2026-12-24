import {
  addDaysIso,
  b64u,
  PortalOwnerResult,
  type PortalOwnerView,
  type PortalOwnerCommand,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { api, ApiError } from '../../api/client';
import { vault } from '../../local/vault';
import { createAppointmentRecord, updateAppointmentOccurrence } from '../../local/appointments';
import { saveQueue } from '../../local/save-queue';
import {
  selectAppointments,
  selectAppointmentsForClient,
  selectClient,
  selectProfile,
  useEntities,
  type EntitiesState,
} from '../../local/entities';
import { calendarNow, checkAvailability, DEFAULT_CALENDAR } from '../calendar/availability';
import { busyElsewhere, calendarUnchecked, freeDay } from '../calendar/free-days';
import { collectOccurrencesInRange } from '../calendar/calendar-utils';
import { withoutExternalConflicts } from '../calendar/external-calendar';
import { deriveAccess, encodeContent, generateInvite, Invitation, readPage } from './access';
import type { OfferedTime, PatientSession, PublishedPage } from './model';

export interface OwnerInfo {
  wire: PortalOwnerView;
  access?: { invite: Invitation; session: PatientSession; invalidReply: boolean };
}
export function managerProblem(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 409)
      return 'Portalul s-a modificat. Reîncarcă pentru a vedea ultima versiune înainte de a continua.';
    if (e.status === 404)
      return 'Accesul a expirat sau dosarul nu s-a sincronizat încă. Reîncarcă portalul.';
    if (e.status === 429)
      return 'Ai făcut prea multe încercări. Încearcă din nou în câteva minute.';
  }
  if (e instanceof Error && e.message === 'limit')
    return 'Conținutul este prea mare. Scurtează fișa de lucru.';
  if (e instanceof Error && e.message === 'unchecked')
    return 'Calendarul conectat nu a fost verificat de curând pentru această dată. Sincronizează-l în Calendar, apoi încearcă din nou. Se pot verifica doar următoarele 60 de zile.';
  if (e instanceof Error && e.message === 'taken')
    return 'Ora cerută nu mai este liberă în programul tău. Alege alta în calendar și anunță pacientul.';
  if (e instanceof Error && e.message === 'stale')
    return 'Datele s-au schimbat. Verifică selecția și reîncearcă.';
  return 'Nu am putut verifica portalul. Verifică internetul și reîncarcă pagina.';
}
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** How far ahead the portal shows visits, so also how far a time may be offered. */
export const HORIZON_DAYS = 90;
export function upcoming(state: EntitiesState, clientId: string) {
  const client = selectClient(state, clientId);
  if (!client || client.deletedHlc) return [];
  const { day, minute } = calendarNow();
  const allowed = selectAppointmentsForClient(state, clientId).filter((a) => !a.conflicts.length);
  return collectOccurrencesInRange(
    allowed,
    new Map([[client.id, client]]),
    day,
    addDaysIso(day, HORIZON_DAYS),
  ).filter(
    (o) =>
      (o.status === 'programata' || o.status === 'confirmata') &&
      (o.effectiveDate > day || toMinutes(o.startTime) > minute),
  );
}
export function visitId(o: ExpandedOccurrence) {
  return [o.appointmentId, o.originalDate, o.effectiveDate, o.startTime, o.durationMin].join('/');
}
export async function publishedVisit(o: ExpandedOccurrence) {
  const key = b64u.encode(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tf/visit/v1/' + visitId(o))),
    ),
  );
  return {
    key,
    date: o.effectiveDate,
    time: o.startTime,
    duration: o.durationMin,
    confirmed: o.status === 'confirmata',
  };
}
/** Is this time still free and inside the working hours? */
export function isFree(
  state: Pick<EntitiesState, 'records'>,
  { date, time }: OfferedTime,
  duration: number,
) {
  return freeDay(state, date, duration, busyElsewhere()).slots.includes(time);
}
/** The same rules for a booked visit that moves: its old time does not stand in the way. */
function fits(state: EntitiesState, { date, time }: OfferedTime, visit: ExpandedOccurrence) {
  const { day, minute } = calendarNow();
  if (date < day || (date === day && toMinutes(time) <= minute)) return false;
  const calendar = selectProfile(state).calendar ?? DEFAULT_CALENDAR;
  const result = checkAvailability(
    { date, startTime: time, durationMin: visit.durationMin, status: 'programata', series: null },
    selectAppointments(state).filter(
      ({ data }) => selectClient(state, data.clientId)?.deletedHlc === null,
    ),
    { id: visit.appointmentId, originalDate: visit.originalDate },
    0,
    calendar,
  );
  if (!result || result.conflict || result.outside || result.insufficientBreak) return false;
  const { durationMin } = visit;
  return !!withoutExternalConflicts([time], date, durationMin, calendar.bufferMin, busyElsewhere())
    .length;
}
/** The booked visit at the time a patient asked for. */
export const bookedAt = (visits: readonly ExpandedOccurrence[], asked?: OfferedTime) =>
  asked && visits.find((o) => o.effectiveDate === asked.date && o.startTime === asked.time);

/** Books what the patient asked for, or moves one visit there. Checks the calendar once more. */
export async function bookRequest(
  clientId: string,
  asked: OfferedTime,
  duration: number,
  moved?: ExpandedOccurrence,
) {
  const state = useEntities.getState();
  if (calendarUnchecked(asked.date)) throw Error('unchecked');
  if (moved ? !fits(state, asked, moved) : !isFree(state, asked, duration)) throw Error('taken');
  let id: string;
  if (moved) {
    id = moved.appointmentId;
    updateAppointmentOccurrence(id, moved.originalDate, {
      date: asked.date,
      startTime: asked.time,
      status: 'confirmata',
    });
  } else
    id = createAppointmentRecord({
      clientId,
      date: asked.date,
      startTime: asked.time,
      durationMin: duration,
      status: 'confirmata',
    });
  await saveQueue.flush();
  if (saveQueue.has(id)) throw Error('stale');
}
function purpose(id: string, locator: string) {
  return 'portal:' + id + ':' + locator;
}
async function request(command: PortalOwnerCommand, active: () => boolean) {
  if (!active() || !vault.userId) throw Error('expired');
  const { portal: wire } = await api
    .post('/portal/owner', command, PortalOwnerResult, {
      'X-Terafolio-User': vault.userId,
    })
    .catch((error: unknown) => {
      // A previous account's late response must never lock a different vault.
      if (error instanceof ApiError && error.code === 'unauthorized' && active())
        window.dispatchEvent(new Event('tf-unauthorized'));
      throw error;
    });
  if (!active()) throw Error('expired');
  if (!wire) return null;
  if (wire.recordId !== command.recordId) throw Error('invalid');
  const info: OwnerInfo = { wire };
  try {
    const invite = Invitation.parse(
      await vault.openPrivate(purpose(wire.recordId, wire.locator), wire.wrap),
    );
    const keys = await deriveAccess(invite);
    let invalidReply = false;
    const session = await readPage(keys, wire).catch(async () => {
      invalidReply = true;
      return readPage(keys, { ...wire, reply: null });
    });
    if (active()) info.access = { invite, session, invalidReply };
  } catch {
    // Preserve the owner's ability to revoke an unreadable invitation.
  }
  if (!active()) throw Error('expired');
  return info;
}
export async function getPortal(recordId: string, active: () => boolean) {
  return request({ recordId, op: 'read' }, active);
}
export function revokePortal(
  { recordId, locator, revision }: PortalOwnerView,
  active: () => boolean,
) {
  return request({ recordId, locator, revision, op: 'revoke' }, active);
}
export async function publishPage(
  recordId: string,
  previous: OwnerInfo | null,
  data: PublishedPage,
  days: 7 | 30 | 90,
  active: () => boolean,
) {
  if (!active()) throw Error('expired');
  if (previous && !previous.access) throw Error('invalid');
  await saveQueue.flush();
  if (!active() || saveQueue.has(recordId)) throw Error('stale');
  const invite = previous?.access?.invite ?? generateInvite();
  const keys = await deriveAccess(invite);
  const page = await encodeContent(keys, 'page', data);
  if (!active()) throw Error('expired');
  const wrap =
    previous?.wire.wrap ?? (await vault.sealPrivate(purpose(recordId, keys.locator), invite));
  // Verify exactly the same patient, schedule and material before releasing them.
  const snapshot = useEntities.getState();
  const owner = selectClient(snapshot, recordId);
  if (!owner || owner.deletedHlc || owner.conflicts.length) throw Error('stale');
  const options = await Promise.all(upcoming(snapshot, recordId).map(publishedVisit));
  if (
    !active() ||
    snapshot.records !== useEntities.getState().records ||
    data.visits.some((v) => !options.some((o) => o.key === v.key && o.confirmed === v.confirmed)) ||
    data.times?.slots.some((slot) => !isFree(snapshot, slot, data.times?.duration ?? 0)) ||
    (data.worksheet &&
      (data.worksheet.body !== owner.data.worksheet ||
        data.worksheet.title !== owner.data.worksheetTitle))
  )
    throw Error('stale');
  // An offer kept from before can outlive the last look at a connected calendar.
  if (data.times?.slots.some(({ date }) => calendarUnchecked(date))) throw Error('unchecked');
  const locator = keys.locator;
  return request(
    previous
      ? { op: 'publish', recordId, revision: previous.wire.revision, page, locator }
      : { op: 'create', recordId, page, days, wrap, locator, proof: keys.proof },
    active,
  );
}
