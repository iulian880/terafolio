import {
  addDaysIso,
  addMinutesToLocalTime,
  daysBetweenIso,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  type AppointmentData,
  type AppointmentStatus,
  type ExpandedOccurrence,
} from '@dc/shared';
import type { AppointmentRecord } from '../../local/entities';

type Request = Pick<AppointmentData, 'date' | 'startTime' | 'durationMin' | 'status' | 'series'>;
type Booking = Pick<AppointmentRecord, 'id' | 'data'>;
type Edit = { id: string; originalDate?: string };

function occupiesTime(status: AppointmentStatus) {
  return status !== 'anulata' && status !== 'neprezentare';
}

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

function formatTime(min: number) {
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
}

// Use the same local wall times as the calendar. Limit open-ended series to one year.
function checkUntil({ date, series }: Request) {
  if (!series) return { end: date, limited: false };
  const step = series.freq === 'weekly' ? 7 : 14;
  const maxCount = series.count ?? (series.until ? 260 : null);
  const last = maxCount ? addDaysIso(date, (maxCount - 1) * step) : addDaysIso(date, 365);
  if (series.until && series.until <= last) return { end: series.until, limited: false };
  return { end: last, limited: series.count === null };
}

export function checkAvailability(
  request: Request,
  appointments: readonly Booking[],
  editing?: Edit,
  earliestMinute = 0,
) {
  if (!occupiesTime(request.status)) return null;
  const { date, startTime, durationMin } = request;
  const { end, limited } = checkUntil(request);
  // The shared ISO recurrence helpers expect four-digit years, including the next step.
  if (date < '0100-01-02' || end.length !== 10 || end > '9999-12-15') return null;
  const original =
    editing && !editing.originalDate
      ? appointments.find((a) => a.id === editing.id)?.data
      : undefined;
  const draft: AppointmentData = {
    clientId: '',
    note: '',
    sessionId: null,
    tz: DEFAULT_APPOINTMENT_TZ,
    overrides: original?.overrides ?? {},
    date,
    startTime,
    durationMin,
    status: request.status,
    series: request.series ? { ...request.series, until: end } : null,
  };
  // Limit by original recurrence date, then include exceptions moved beyond either boundary.
  const proposed = expandAppointmentOccurrences('', draft, '0100-01-02', '9999-12-15').filter((o) =>
    occupiesTime(o.status),
  );
  if (!proposed.length) return null;

  // Disjoint windows avoid expanding years between distant exceptions.
  const windows: { from: string; to: string }[] = [];
  for (const occ of proposed) {
    const from = addDaysIso(occ.effectiveDate, -1);
    const to = addDaysIso(occ.effectiveDate, 1);
    const last = windows.at(-1);
    if (last && daysBetweenIso(last.to, from) <= 14) last.to = to;
    else windows.push({ from, to });
  }
  const busy = new Map<string, ExpandedOccurrence[]>();
  const index = (occ: ExpandedOccurrence) => {
    const bucket = busy.get(occ.effectiveDate);
    if (bucket) bucket.push(occ);
    else busy.set(occ.effectiveDate, [occ]);
  };
  for (const { id, data } of appointments) {
    if (id === editing?.id && !editing.originalDate) continue;
    for (const { from, to } of windows) {
      for (const occ of expandAppointmentOccurrences(id, data, from, to)) {
        if (id === editing?.id && occ.originalDate === editing.originalDate) continue;
        if (occupiesTime(occ.status)) index(occ);
      }
    }
  }
  // A rescheduled exception can now coincide with another date in the same series.
  for (const occ of proposed) index(occ);

  const movable = (occ: ExpandedOccurrence) =>
    occ.appointmentId === '' && draft.overrides[occ.originalDate]?.startTime === undefined;
  const checks = proposed.map((occ) => {
    const day = occ.effectiveDate;
    const neighbors = [-1, 0, 1].flatMap((offset) => busy.get(addDaysIso(day, offset)) ?? []);
    const ranges = neighbors
      .filter((other) => other !== occ)
      .map((other) => ({
        other,
        offset: daysBetweenIso(day, other.effectiveDate) * 1440,
        fixed: movable(other) ? null : minutes(other.startTime),
      }));
    return { occ, ranges, fixed: movable(occ) ? null : minutes(occ.startTime) };
  });
  function conflict(at: number) {
    for (const { occ, ranges, fixed } of checks) {
      const start = fixed ?? at;
      for (const range of ranges) {
        const otherStart = range.offset + (range.fixed ?? at);
        if (start < otherStart + range.other.durationMin && otherStart < start + occ.durationMin) {
          return range.other;
        }
      }
    }
    return null;
  }
  const selected = minutes(startTime);
  const available: number[] = [];
  if (checks.some((check) => check.fixed === null)) {
    for (let at = 8 * 60; at + durationMin <= 20 * 60; at += 15) {
      if (at >= earliestMinute && at !== selected && !conflict(at)) available.push(at);
    }
  }
  // Prefer nearby alternatives, spaced out rather than offering three adjacent quarter hours.
  available.sort((a, b) => Math.abs(a - selected) - Math.abs(b - selected) || b - a);
  const choices: number[] = [];
  for (const at of available) {
    if (choices.every((other) => Math.abs(at - other) >= 30)) choices.push(at);
    if (choices.length === 3) break;
  }
  return {
    conflict: conflict(selected),
    endTime: addMinutesToLocalTime(date, startTime, durationMin).endTime,
    checkedThrough: limited ? end : null,
    alternatives: choices.sort((a, b) => a - b).map(formatTime),
  };
}
