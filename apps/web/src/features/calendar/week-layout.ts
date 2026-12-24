import type { CalendarPreferences, ExpandedOccurrence } from '@terafolio/shared';

/** Positions are written as data attributes: the strict CSP leaves no room for inline styles. */
export type Point = { h: number; m: number };
export type Placed = {
  occ: ExpandedOccurrence;
  start: Point;
  end: Point;
  lane: number;
  of: number;
};

const STEP = 5;
const DAY = 24 * 60;
const MAX_LANES = 4;

export function toMinutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
export function toPoint(minutes: number): Point {
  const rounded = Math.min(DAY, Math.max(0, Math.round(minutes / STEP) * STEP));
  return { h: Math.floor(rounded / 60), m: rounded % 60 };
}
function endMinutes(occ: ExpandedOccurrence) {
  return occ.endDate === occ.effectiveDate ? toMinutes(occ.endTime) : DAY;
}

/** Whole hours that hold the working program and everything already booked this week. */
export function weekHours(
  days: CalendarPreferences['days'],
  occurrences: readonly ExpandedOccurrence[],
) {
  let from = DAY,
    to = 0;
  for (const day of days) {
    if (!day) continue;
    from = Math.min(from, toMinutes(day.start));
    to = Math.max(to, toMinutes(day.end));
  }
  for (const occ of occurrences) {
    from = Math.min(from, toMinutes(occ.startTime));
    to = Math.max(to, endMinutes(occ));
  }
  if (from >= to) return { from: 8, to: 18 };
  return { from: Math.floor(from / 60), to: Math.ceil(to / 60) };
}

/** Appointments that overlap share the width of the day. */
export function placeDay(occurrences: readonly ExpandedOccurrence[]): Placed[] {
  const sorted = [...occurrences].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const placed: Placed[] = [];
  let group: Placed[] = [];
  let lanes: number[] = [];
  const close = () => {
    for (const item of group) item.of = lanes.length;
    placed.push(...group);
    group = [];
    lanes = [];
  };
  for (const occ of sorted) {
    const start = toMinutes(occ.startTime);
    const end = endMinutes(occ);
    if (lanes.every((until) => until <= start)) close();
    const free = lanes.findIndex((until) => until <= start);
    // Beyond four at once the last lane is shared; the agenda still lists each one.
    const lane = free >= 0 ? free : Math.min(lanes.length, MAX_LANES - 1);
    lanes[lane] = Math.max(lanes[lane] ?? 0, end);
    group.push({ occ, start: toPoint(start), end: toPoint(end), lane, of: 1 });
  }
  close();
  return placed;
}

/** The half hour under the pointer, given how far down the day it is (0 to 1). */
export function slotAt(ratio: number, from: number, to: number) {
  const minutes = from * 60 + Math.floor((ratio * (to - from) * 60) / 30) * 30;
  const last = Math.min(to * 60, DAY) - 30;
  const slot = Math.min(last, Math.max(from * 60, minutes));
  return String(Math.floor(slot / 60)).padStart(2, '0') + ':' + String(slot % 60).padStart(2, '0');
}
