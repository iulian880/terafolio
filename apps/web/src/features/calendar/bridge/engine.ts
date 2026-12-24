import {
  CalendarReply,
  DEFAULT_APPOINTMENT_TZ,
  IsoDateSchema,
  addDaysIso,
  expandAppointmentOccurrences,
  type CalendarAction,
  type CalendarEvent,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { updateAppointmentOccurrence } from '../../../local/appointments';
import { localDb } from '../../../local/db';
import {
  selectAppointment,
  selectAppointments,
  selectClient,
  useEntities,
  type AppointmentRecord,
} from '../../../local/entities';
import { todayIsoDate } from '../../../local/numbering';
import { saveQueue, useSaveStatus } from '../../../local/save-queue';
import { vault } from '../../../local/vault';
import { useSyncStatus } from '../../../sync/status';
import { calendarRange, exportWindow, importWindow, localWindow } from './timing';
import type { BusyWindow } from '../external-calendar';

export interface ManagedLink extends CalendarEvent {
  appointmentId: string;
  originalDate: string;
  recurring: boolean;
  clientCode?: string;
}

export interface CalendarBridgeOptions {
  secret: string;
  links: ManagedLink[];
  request: (action: CalendarAction) => Promise<CalendarReply>;
  current: () => boolean;
  checkpoint: (links: ManagedLink[]) => Promise<void>;
}

export interface Suggestion {
  key: string;
  appointmentId: string;
  originalDate: string;
  kind: 'move' | 'cancel';
  /** Local wall times in Europe/Bucharest, e.g. 2026-03-15T10:00:00. */
  local: BusyWindow;
  remote: BusyWindow | null;
  /** A collision, unsupported time or a completed visit. Keep the local version only. */
  blocked: boolean;
  /** The appointment and provider have both moved since the previous sync. */
  conflict: boolean;
  /** Opaque values for revalidation. Never send these snapshots to providers. */
  revision: string;
  event: CalendarEvent | null;
}

export interface SyncResult {
  links: ManagedLink[];
  suggestions: Suggestion[];
  busy: BusyWindow[];
  pushed: number;
  removed: number;
  conflicts: number;
  more: boolean;
}

const batchLimit = 30;
const maxEvents = 1500;
const unsafeCode = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const encoder = new TextEncoder();
const sameTime = (a: BusyWindow, b: BusyWindow) => a.start === b.start && a.end === b.end;
const unchanged = (a: CalendarEvent, b: CalendarEvent) =>
  a.key === b.key && a.etag === b.etag && sameTime(a, b);
const overlaps = (a: BusyWindow, b: BusyWindow) => a.start < b.end && a.end > b.start;

async function deviceKey(secret: string) {
  if (!/^[a-f0-9]{32}$/.test(secret)) throw Error('invalid');
  const bytes = Uint8Array.from({ length: 16 }, (_, i) =>
    Number.parseInt(secret.slice(2 * i, 2 * i + 2), 16),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    bytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  bytes.fill(0);
  return async (appointmentId: string, originalDate: string) => {
    const data = encoder.encode(
      JSON.stringify(['terafolio/calendar/v1', appointmentId, originalDate]),
    );
    const signed = await crypto.subtle.sign('HMAC', key, data);
    return Array.from(new Uint8Array(signed, 0, 16), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  };
}

type Visit = {
  key: string;
  originalDate: string;
  appointment: AppointmentRecord;
  occurrence: ExpandedOccurrence;
  times: BusyWindow;
  code: string;
};
function clientCode(appointment: AppointmentRecord) {
  if (appointment.conflicts.length || appointment.data.tz !== DEFAULT_APPOINTMENT_TZ) return;
  const client = selectClient(useEntities.getState(), appointment.data.clientId);
  if (!client || client.deletedHlc || client.conflicts.length) return;
  if (unsafeCode.test(client.data.code)) return;
  const code = client.data.code.trim().toUpperCase();
  if (code && code.length <= 4) return code;
}

function managed(visit: Visit, event: CalendarEvent, clientCode: string | undefined): ManagedLink {
  return {
    ...event,
    appointmentId: visit.appointment.id,
    originalDate: visit.originalDate,
    recurring: visit.occurrence.isRecurring,
    ...(clientCode ? { clientCode } : {}),
  };
}

function verifyReady() {
  const local = useSaveStatus.getState(),
    sync = useSyncStatus.getState();
  if (
    local.pending ||
    local.state !== 'ok' ||
    sync.state !== 'idle' ||
    sync.pending ||
    sync.lastSyncAt === null ||
    sync.oversized
  )
    throw Error('not-ready');
}

function checked(reply: CalendarReply) {
  const parsed = CalendarReply.safeParse(reply);
  if (!parsed.success) throw Error('invalid');
  return parsed.data;
}

// Only the bound provider adapter knows credentials. Outgoing actions are built
// field by field; local links, appointment records and suggestions never cross it.
async function openBridge(options: CalendarBridgeOptions) {
  const epoch = vault.epoch;
  const range = calendarRange();
  function active() {
    if (
      !options.current() ||
      !vault.isUnlocked() ||
      vault.epoch !== epoch ||
      todayIsoDate() !== range.first
    )
      throw Error('stale');
  }
  function ready() {
    active();
    verifyReady();
  }
  ready();
  const keyFor = await deviceKey(options.secret);
  const links = new Map<string, ManagedLink>();
  const singles = new Map<string, ManagedLink>();
  const inRange = ({ start }: BusyWindow) => start >= range.from && start < range.to;
  if (options.links.length > maxEvents) throw Error('limit');
  for (const entry of options.links) {
    if (!inRange(entry)) continue;
    if (
      links.has(entry.key) ||
      !IsoDateSchema.safeParse(entry.originalDate).success ||
      entry.key !== (await keyFor(entry.appointmentId, entry.originalDate))
    )
      throw Error('invalid');
    if (!entry.recurring) {
      if (singles.has(entry.appointmentId)) throw Error('invalid');
      singles.set(entry.appointmentId, entry);
    }
    links.set(entry.key, { ...entry });
  }
  ready();
  const reply = checked(await options.request({ op: 'list', from: range.from, to: range.to }));
  ready();
  if (reply.kind !== 'list') throw Error('invalid');
  const events = new Map<string, CalendarEvent>();
  for (const event of reply.events) {
    if (events.has(event.key) || event.start >= event.end) throw Error('invalid');
    events.set(event.key, event);
  }
  const visits = new Map<string, Visit>();
  let converted = false;
  const state = useEntities.getState();
  const records = selectAppointments(state);
  const slots: ExpandedOccurrence[] = [];
  let conflicts = 0;
  for (const appointment of records) {
    const code = clientCode(appointment);
    const occurrences = expandAppointmentOccurrences(
      appointment.id,
      appointment.data,
      addDaysIso(range.first, -1),
      addDaysIso(range.last, 1),
    );
    for (const occurrence of occurrences) {
      if (occurrence.status === 'anulata' || occurrence.status === 'neprezentare') continue;
      slots.push(occurrence);
      if (occurrence.effectiveDate < range.first || occurrence.effectiveDate > range.last) continue;
      const times = exportWindow(occurrence);
      if (!times || !code) {
        conflicts++;
        continue;
      }
      // A single appointment changes data.date when moved. Keep its original
      // identity; a recurring exception already retains its original date.
      const linked = occurrence.isRecurring ? undefined : singles.get(appointment.id);
      const originalDate = linked?.originalDate ?? occurrence.originalDate;
      const key = linked?.key ?? (await keyFor(appointment.id, originalDate));
      if (visits.has(key)) throw Error('invalid');
      const previous = links.get(key);
      if (previous && previous.recurring !== occurrence.isRecurring) {
        // A series can become a single appointment (or vice versa) while
        // retaining the same HMAC-bound appointment and original date.
        links.set(key, { ...previous, recurring: occurrence.isRecurring });
        converted = true;
      }
      visits.set(key, { key, originalDate, appointment, occurrence, times, code });
    }
  }
  ready();
  if (state.records !== useEntities.getState().records) throw Error('stale');
  for (const event of reply.events) {
    // Both adapters separate managed Terafolio keys from unrelated busy slots.
    // A second device has a different secret, so publishing here would duplicate
    // the other replica's appointments. Check before *any* write or approval.
    if (inRange(event) && !links.has(event.key) && !visits.has(event.key))
      throw Error('foreign-calendar');
  }
  const busy = reply.busy.map(localWindow);

  function live(visit: Visit) {
    ready();
    if (
      selectAppointment(useEntities.getState(), visit.appointment.id) !== visit.appointment ||
      clientCode(visit.appointment) !== visit.code
    )
      throw Error('stale');
  }
  async function checkpoint() {
    active();
    await options.checkpoint(Array.from(links.values(), (entry) => ({ ...entry })));
    active();
  }
  async function put(visit: Visit, remote: CalendarEvent | undefined) {
    live(visit);
    if (!links.has(visit.key) && links.size >= maxEvents) throw Error('limit');
    const result = checked(
      await options.request({
        op: 'put',
        key: visit.key,
        etag: remote?.etag ?? null,
        start: visit.times.start,
        end: visit.times.end,
        clientCode: visit.code,
      }),
    );
    if (
      result.kind !== 'put' ||
      result.event.key !== visit.key ||
      !sameTime(result.event, visit.times)
    )
      throw Error('invalid');
    events.set(visit.key, result.event);
    links.set(visit.key, managed(visit, result.event, visit.code));
    await checkpoint();
  }

  return {
    range,
    inRange,
    links,
    events,
    visits,
    slots,
    busy,
    conflicts,
    converted,
    ready,
    active,
    live,
    checkpoint,
    put,
    complete: events.size < maxEvents,
  };
}
type Bridge = Awaited<ReturnType<typeof openBridge>>;

function suggestion(
  bridge: Bridge,
  visit: Visit,
  link: ManagedLink,
  remote: CalendarEvent | undefined,
): Suggestion {
  const local = localWindow(visit.times),
    target = remote ? localWindow(remote) : null;
  const { occurrence, appointment } = visit;
  const blocked =
    occurrence.status === 'efectuata' ||
    (!!remote &&
      (!bridge.inRange(remote) ||
        !importWindow(remote) ||
        (!!target &&
          (bridge.busy.some((slot) => overlaps(target, slot)) ||
            bridge.slots.some((other) => {
              if (
                other.appointmentId === occurrence.appointmentId &&
                other.originalDate === occurrence.originalDate
              )
                return false;
              return overlaps(target, {
                start: other.effectiveDate + 'T' + other.startTime + ':00',
                end: other.endDate + 'T' + other.endTime + ':00',
              });
            })))));
  return {
    key: visit.key,
    appointmentId: appointment.id,
    originalDate: visit.originalDate,
    local,
    remote: target,
    kind: remote ? 'move' : 'cancel',
    event: remote ?? null,
    blocked,
    conflict: !sameTime(link, visit.times),
    revision: JSON.stringify([
      link.etag,
      link.start,
      link.end,
      link.clientCode,
      // Another exception in the same series may already have been approved.
      // Only this override and changes to the common fields invalidate it.
      {
        ...appointment.fields,
        overrides: appointment.data.overrides[occurrence.originalDate]?.hlc,
      },
      occurrence.clientId,
      occurrence.status,
      occurrence.sessionId,
      visit.code,
    ]),
  };
}

async function explicitlyRemoved(
  link: ManagedLink,
  record: AppointmentRecord | undefined,
  bridge: Bridge,
) {
  if (!record) {
    // An empty or partially hydrated replica is not a deletion. Require positive
    // evidence from the acknowledged local tombstone, not just a missing ID.
    const row = await localDb.records.get(link.appointmentId);
    return !!row?.deleted && !row.dirty && row.seq > 0;
  }
  if (!clientCode(record)) return false;
  const { data } = record;
  const override = data.overrides[link.originalDate];
  if (link.recurring && override?.deleted) return true;
  const originalDate = data.series ? link.originalDate : data.date;
  const effectiveDate = data.overrides[originalDate]?.date ?? originalDate;
  // Query this exact exception, including dates outside the rolling window.
  // A rescheduled occurrence is still part of the series, unlike a date that
  // stopped existing when its count, frequency or start date changed.
  const occurrence = expandAppointmentOccurrences(
    record.id,
    data,
    effectiveDate,
    effectiveDate,
  ).find((o) => o.originalDate === originalDate);
  const removedFromSeries = data.series
    ? !occurrence
    : link.recurring && data.date !== link.originalDate;
  if (removedFromSeries) {
    if (
      !bridge.complete ||
      override?.sessionId ||
      data.sessionId ||
      (override?.status ?? data.status) === 'efectuata'
    )
      return false;
    // Do not remove the old series during a conversion unless the replacement
    // single appointment is safely represented or has been explicitly cancelled.
    if (data.series) return true;
    if (!occurrence || effectiveDate < bridge.range.first || effectiveDate > bridge.range.last)
      return false;
    if (occurrence.status === 'anulata' || occurrence.status === 'neprezentare') return true;
    for (const visit of bridge.visits.values()) {
      if (visit.appointment !== record || visit.occurrence.isRecurring) continue;
      const current = bridge.links.get(visit.key),
        remote = bridge.events.get(visit.key);
      return !!current && !!remote && unchanged(current, remote) && sameTime(current, visit.times);
    }
    return false;
  }
  return (
    !!occurrence &&
    effectiveDate >= bridge.range.first &&
    effectiveDate <= bridge.range.last &&
    (occurrence.status === 'anulata' || occurrence.status === 'neprezentare')
  );
}

export async function syncCalendar(options: CalendarBridgeOptions): Promise<SyncResult> {
  const bridge = await openBridge(options);
  const { links, events, visits } = bridge;
  const suggestions: Suggestion[] = [];
  let pushed = 0,
    removed = 0,
    more = false,
    conflicts = bridge.conflicts;
  let changed = bridge.converted || links.size !== options.links.length;
  for (const visit of visits.values()) {
    bridge.live(visit);
    const link = links.get(visit.key);
    const remote = events.get(visit.key);
    if (remote && !bridge.inRange(remote)) {
      conflicts++;
      continue;
    }

    if (remote && sameTime(remote, visit.times) && (!link || visit.code === link.clientCode)) {
      // Recover safely from an interrupted checkpoint. A matching keyed event
      // is ours, but a missing local snapshot is never permission to overwrite.
      if (!link || !unchanged(link, remote)) {
        links.set(visit.key, managed(visit, remote, link?.clientCode));
        changed = true;
      }
      continue;
    }
    if (!link && remote) {
      conflicts++;
      continue;
    }
    if (link && !bridge.complete && !remote) {
      conflicts++;
      continue;
    }
    if (link && (!remote || !unchanged(link, remote))) {
      // Even if the times match the baseline, a changed ETag protects provider edits.
      if (remote && sameTime(remote, visit.times)) {
        links.set(visit.key, managed(visit, remote, link.clientCode));
        changed = true;
        continue;
      }
      const proposed = suggestion(bridge, visit, link, remote);
      suggestions.push(proposed);
      if (proposed.conflict || proposed.blocked) conflicts++;
      continue;
    }
    if (pushed + removed >= batchLimit) {
      more = true;
      continue;
    }
    await bridge.put(visit, remote);
    pushed++;
    changed = false;
  }

  for (const link of links.values()) {
    if (visits.has(link.key)) continue;
    const remote = events.get(link.key);
    if (remote && (!bridge.inRange(remote) || !unchanged(remote, link))) {
      conflicts++;
      continue;
    }
    const row = selectAppointment(useEntities.getState(), link.appointmentId);
    if (!(await explicitlyRemoved(link, row, bridge))) continue;
    bridge.ready();
    if (selectAppointment(useEntities.getState(), link.appointmentId) !== row) throw Error('stale');
    if (!remote) {
      if (bridge.complete) {
        links.delete(link.key);
        changed = true;
      }
      continue;
    }
    if (pushed + removed >= batchLimit) {
      more = true;
      continue;
    }
    const reply = checked(await options.request({ op: 'delete', key: link.key, etag: link.etag }));
    if (reply.kind !== 'deleted') throw Error('invalid');
    links.delete(link.key);
    await bridge.checkpoint();
    removed++;
    changed = false;
  }
  bridge.active();
  if (changed) await bridge.checkpoint();
  return {
    links: [...links.values()],
    suggestions,
    busy: bridge.busy,
    conflicts,
    pushed,
    removed,
    more,
  };
}

export async function applySuggestion(
  options: CalendarBridgeOptions,
  proposed: Suggestion,
  choice: 'remote' | 'local',
): Promise<void> {
  const bridge = await openBridge(options);
  const link = bridge.links.get(proposed.key),
    visit = bridge.visits.get(proposed.key);
  const remote = bridge.events.get(proposed.key);
  if (
    !link ||
    !visit ||
    proposed.appointmentId !== link.appointmentId ||
    proposed.originalDate !== link.originalDate ||
    (remote
      ? !proposed.event ||
        !unchanged(remote, proposed.event) ||
        !bridge.inRange(remote) ||
        sameTime(remote, visit.times)
      : !bridge.complete || proposed.event !== null)
  )
    throw Error('stale');
  bridge.live(visit);
  const latest = suggestion(bridge, visit, link, remote);
  if (
    latest.kind !== proposed.kind ||
    latest.revision !== proposed.revision ||
    !sameTime(latest.local, proposed.local) ||
    (latest.remote
      ? !proposed.remote || !sameTime(latest.remote, proposed.remote)
      : proposed.remote !== null)
  )
    throw Error('stale');
  if (choice === 'local') {
    await bridge.put(visit, remote);
    return;
  }
  if (choice !== 'remote' || latest.blocked || proposed.blocked) throw Error('conflict');
  const move = remote && importWindow(remote);
  if (remote && !move) throw Error('conflict');
  const original = visit.occurrence;
  // No await between the last check and the synchronous local update. The
  // occurrence helper merges the patch with existing overrides and session links.
  updateAppointmentOccurrence(
    link.appointmentId,
    original.originalDate,
    move ?? { status: 'anulata' },
  );
  await saveQueue.flush(link.appointmentId);
  bridge.active();
  // The new time is already in place, so this must not read as a request to retry.
  if (saveQueue.has(link.appointmentId)) throw Error('unsaved');
  const stored = selectAppointment(useEntities.getState(), link.appointmentId);
  if (!stored || clientCode(stored) !== visit.code || stored.data.clientId !== original.clientId)
    throw Error('stale');
  const day = move?.date ?? original.effectiveDate;
  const saved = expandAppointmentOccurrences(stored.id, stored.data, day, day).find(
    (o) =>
      o.isRecurring === link.recurring && (!o.isRecurring || o.originalDate === link.originalDate),
  );
  if (
    !saved ||
    saved.sessionId !== original.sessionId ||
    saved.status !== (move ? original.status : 'anulata') ||
    (move && (saved.startTime !== move.startTime || saved.durationMin !== move.durationMin))
  )
    throw Error('stale');
  if (remote) bridge.links.set(link.key, managed(visit, remote, link.clientCode));
  else bridge.links.delete(link.key);
  await bridge.checkpoint();
}
