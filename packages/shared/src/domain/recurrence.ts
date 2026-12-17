import {
  DEFAULT_APPOINTMENT_TZ,
  type AppointmentData,
  type AppointmentStatus,
} from './appointment.js';
import { IsoDateSchema } from './client.js';

export interface ExpandedOccurrence {
  appointmentId: string;
  clientId: string;
  originalDate: string;
  effectiveDate: string;
  startTime: string;
  endTime: string;
  endDate: string;
  tz: string;
  durationMin: number;
  status: AppointmentStatus;
  note: string;
  isRecurring: boolean;
  hasOverride: boolean;
  sessionId: string | null;
}

const MS_PER_DAY = 86_400_000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function parseIsoDateParts(date: string): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

function formatUtcDate(dt: Date): string {
  return `${pad4(dt.getUTCFullYear())}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function parseLocalTimeParts(time: string): [number, number] {
  return [Number(time.slice(0, 2)), Number(time.slice(3, 5))];
}

function getFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

function getZonedWallMs(utcMs: number, tz: string): number {
  const parts = getFormatter(tz).formatToParts(new Date(utcMs));
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number(part.value);
        break;
      case 'month':
        month = Number(part.value);
        break;
      case 'day':
        day = Number(part.value);
        break;
      case 'hour':
        hour = Number(part.value);
        if (hour === 24) hour = 0;
        break;
      case 'minute':
        minute = Number(part.value);
        break;
      case 'second':
        second = Number(part.value);
        break;
    }
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, 0);
}

function getTzOffsetMs(utcMs: number, tz: string): number {
  return getZonedWallMs(utcMs, tz) - utcMs;
}

export function compareIsoDate(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = parseIsoDateParts(date);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatUtcDate(dt);
}

export function daysBetweenIso(from: string, to: string): number {
  const [fy, fm, fd] = parseIsoDateParts(from);
  const [ty, tm, td] = parseIsoDateParts(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY);
}

export function addMinutesToLocalTime(
  date: string,
  time: string,
  durationMin: number,
): { endDate: string; endTime: string } {
  const [hh, mm] = parseLocalTimeParts(time);
  const totalMinutes = hh * 60 + mm + durationMin;
  const dayOffset = Math.floor(totalMinutes / 1440);
  const remMinutes = ((totalMinutes % 1440) + 1440) % 1440;
  const endH = Math.floor(remMinutes / 60);
  const endM = remMinutes % 60;
  const endDate = dayOffset === 0 ? date : addDaysIso(date, dayOffset);
  return { endDate, endTime: `${pad2(endH)}:${pad2(endM)}` };
}

export function weekBoundsIso(date: string): { start: string; end: string } {
  const [y, m, d] = parseIsoDateParts(date);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const offsetFromMonday = (dow + 6) % 7;
  const start = addDaysIso(date, -offsetFromMonday);
  const end = addDaysIso(start, 6);
  return { start, end };
}

export function monthBoundsIso(year: number, month: number): { start: string; end: string } {
  const start = `${pad4(year)}-${pad2(month)}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0));
  const end = formatUtcDate(lastDay);
  return { start, end };
}

export function monthGridIso(year: number, month: number): string[] {
  const { start: firstDay, end: lastDay } = monthBoundsIso(year, month);
  const gridStart = weekBoundsIso(firstDay).start;
  const gridEnd = weekBoundsIso(lastDay).end;
  const totalDays = daysBetweenIso(gridStart, gridEnd) + 1;
  const grid: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    grid.push(addDaysIso(gridStart, i));
  }
  return grid;
}

export function zonedDateTimeToUtc(
  date: string,
  time: string,
  tz: string = DEFAULT_APPOINTMENT_TZ,
): Date {
  const [y, m, d] = parseIsoDateParts(date);
  const [hh, mm] = parseLocalTimeParts(time);
  const targetWallMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  const offBefore = getTzOffsetMs(targetWallMs - MS_PER_DAY, tz);
  const offAt = getTzOffsetMs(targetWallMs, tz);
  const offAfter = getTzOffsetMs(targetWallMs + MS_PER_DAY, tz);

  const distinctOffsets = Array.from(new Set([offBefore, offAt, offAfter]));
  const candidates = distinctOffsets.map((offset) => targetWallMs - offset).sort((a, b) => a - b);

  for (const cand of candidates) {
    if (getZonedWallMs(cand, tz) === targetWallMs) {
      return new Date(cand);
    }
  }

  // Non-existent wall time (spring-forward DST gap): advance deterministically using pre-transition offset.
  return new Date(targetWallMs - offBefore);
}

function buildOccurrence(
  appointmentId: string,
  data: AppointmentData,
  originalDate: string,
): ExpandedOccurrence {
  const override = data.overrides[originalDate];
  const effectiveDate = override?.date ?? originalDate;
  const startTime = override?.startTime ?? data.startTime;
  const durationMin = override?.durationMin ?? data.durationMin;
  const { endDate, endTime } = addMinutesToLocalTime(effectiveDate, startTime, durationMin);
  return {
    appointmentId,
    clientId: data.clientId,
    originalDate,
    effectiveDate,
    startTime,
    endTime,
    endDate,
    tz: data.tz,
    durationMin,
    status: override?.status ?? data.status,
    note: override?.note ?? data.note,
    isRecurring: data.series !== null,
    hasOverride: override !== undefined,
    sessionId: override?.sessionId !== undefined ? override.sessionId : data.sessionId,
  };
}

function isInRange(date: string, rangeStart: string, rangeEnd: string): boolean {
  return compareIsoDate(date, rangeStart) >= 0 && compareIsoDate(date, rangeEnd) <= 0;
}

export function expandAppointmentOccurrences(
  appointmentId: string,
  data: AppointmentData,
  rangeStart: string,
  rangeEnd: string,
): ExpandedOccurrence[] {
  if (compareIsoDate(rangeStart, rangeEnd) > 0) {
    return [];
  }

  if (data.series === null) {
    const occ = buildOccurrence(appointmentId, data, data.date);
    return isInRange(occ.effectiveDate, rangeStart, rangeEnd) ? [occ] : [];
  }

  const series = data.series;
  const stepDays = series.freq === 'weekly' ? 7 : 14;
  const results: ExpandedOccurrence[] = [];
  const seenOriginalDates = new Set<string>();

  const maxDate =
    series.until !== null && compareIsoDate(series.until, rangeEnd) < 0 ? series.until : rangeEnd;

  if (compareIsoDate(data.date, maxDate) <= 0) {
    const diffToStart = daysBetweenIso(data.date, rangeStart);
    const startIdx = diffToStart <= 0 ? 0 : Math.ceil(diffToStart / stepDays);

    for (let k = startIdx; ; k++) {
      if (series.count !== null && k >= series.count) {
        break;
      }
      const originalDate = addDaysIso(data.date, k * stepDays);
      if (compareIsoDate(originalDate, maxDate) > 0) {
        break;
      }
      seenOriginalDates.add(originalDate);
      if (data.overrides[originalDate]?.deleted) continue;
      const occ = buildOccurrence(appointmentId, data, originalDate);
      if (isInRange(occ.effectiveDate, rangeStart, rangeEnd)) {
        results.push(occ);
      }
    }
  }

  for (const originalDate of Object.keys(data.overrides)) {
    if (seenOriginalDates.has(originalDate) || data.overrides[originalDate]?.deleted) {
      continue;
    }
    if (!IsoDateSchema.safeParse(originalDate).success) {
      continue;
    }
    const diff = daysBetweenIso(data.date, originalDate);
    if (diff < 0 || diff % stepDays !== 0) {
      continue;
    }
    const idx = diff / stepDays;
    if (series.count !== null && idx >= series.count) {
      continue;
    }
    if (series.until !== null && compareIsoDate(originalDate, series.until) > 0) {
      continue;
    }
    seenOriginalDates.add(originalDate);
    const occ = buildOccurrence(appointmentId, data, originalDate);
    if (isInRange(occ.effectiveDate, rangeStart, rangeEnd)) {
      results.push(occ);
    }
  }

  results.sort(
    (a, b) =>
      compareIsoDate(a.effectiveDate, b.effectiveDate) ||
      a.startTime.localeCompare(b.startTime) ||
      compareIsoDate(a.originalDate, b.originalDate),
  );

  return results;
}
