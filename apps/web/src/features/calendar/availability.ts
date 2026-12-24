import {
  addDaysIso,
  addMinutesToLocalTime,
  daysBetweenIso,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  type AppointmentData,
  type AppointmentStatus,
  type CalendarPreferences,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import type { AppointmentRecord } from '../../local/entities';
import { isoWeekdayIndex } from './calendar-utils';
import { todayIsoDate } from '../../local/numbering';

export const DEFAULT_CALENDAR: CalendarPreferences = {
  bufferMin: 0,
  days: Array.from({ length: 7 }, () => ({ start: '08:00', end: '20:00' })),
};

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function calendarNow(now = new Date()) {
  return { day: todayIsoDate(now), minute: minutes(clock.format(now)) };
}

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
  calendar: CalendarPreferences = DEFAULT_CALENDAR,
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
    const hours = calendar.days[isoWeekdayIndex(day)];
    return {
      occ,
      ranges,
      fixed: movable(occ) ? null : minutes(occ.startTime),
      first: hours ? minutes(hours.start) : 1440,
      last: hours ? minutes(hours.end) - occ.durationMin : -1,
    };
  });
  function conflict(at: number, pause: number) {
    for (const { occ, ranges, fixed } of checks) {
      const start = fixed ?? at;
      for (const range of ranges) {
        const otherStart = range.offset + (range.fixed ?? at);
        if (
          start < otherStart + range.other.durationMin + pause &&
          otherStart < start + occ.durationMin + pause
        ) {
          return range.other;
        }
      }
    }
    return null;
  }
  const selected = minutes(startTime);
  const outside = checks.find(
    ({ first, last, fixed }) => (fixed ?? selected) < first || (fixed ?? selected) > last,
  );
  const overlap = conflict(selected, 0);
  const insufficientBreak =
    calendar.bufferMin && !overlap ? conflict(selected, calendar.bufferMin) : null;
  const slots: number[] = [];
  const variable = checks.filter((check) => check.fixed === null);
  if (variable.length > 0) {
    const first = Math.max(...variable.map((check) => check.first));
    const last = Math.min(...variable.map((check) => check.last));
    for (let at = first; at <= last; at += 15) {
      if (at >= earliestMinute && !conflict(at, calendar.bufferMin)) slots.push(at);
    }
  }
  const available = slots.filter((at) => at !== selected);
  // Prefer nearby alternatives, spaced out rather than offering three adjacent quarter hours.
  available.sort((a, b) => Math.abs(a - selected) - Math.abs(b - selected) || b - a);
  const choices: number[] = [];
  for (const at of available) {
    if (choices.every((other) => Math.abs(at - other) >= 30)) choices.push(at);
    if (choices.length === 3) break;
  }
  return {
    conflict: overlap,
    outside: outside?.occ.effectiveDate,
    insufficientBreak,
    bufferMin: calendar.bufferMin,
    slots: slots.map(formatTime),
    endTime: addMinutesToLocalTime(date, startTime, durationMin).endTime,
    checkedThrough: limited ? end : null,
    alternatives: choices.sort((a, b) => a - b).map(formatTime),
  };
}
