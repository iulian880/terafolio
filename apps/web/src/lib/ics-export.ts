import {
  DEFAULT_APPOINTMENT_TZ,
  formatDossierNumber,
  zonedDateTimeToUtc,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import type { ClientRecord } from '../local/entities';

const ICS_MAX_LINE_OCTETS = 75;
const UTF8_ENCODER = new TextEncoder();

const VTIMEZONE_BUCHAREST = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Bucharest',
  'X-LIC-LOCATION:Europe/Bucharest',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0300',
  'TZNAME:EEST',
  'DTSTART:19700329T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0300',
  'TZOFFSETTO:+0200',
  'TZNAME:EET',
  'DTSTART:19701025T040000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function formatUtcStamp(date: Date): string {
  return (
    `${pad4(date.getUTCFullYear())}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function compactDate(isoDate: string): string {
  return `${isoDate.slice(0, 4)}${isoDate.slice(5, 7)}${isoDate.slice(8, 10)}`;
}

function compactTime(localTime: string): string {
  return `${localTime.slice(0, 2)}${localTime.slice(3, 5)}`;
}

/**
 * Implicit interval for calendar export: today → +3 calendar months,
 * clamped to the last valid day of the target month (e.g. 2026-11-30 → 2027-02-28).
 */
export function defaultIcsRange(todayIso: string): { from: string; to: string } {
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  const day = Number(todayIso.slice(8, 10));

  const totalMonths = year * 12 + (month - 1) + 3;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDayOfTargetMonth);

  return {
    from: todayIso,
    to: `${pad4(targetYear)}-${pad2(targetMonth)}-${pad2(targetDay)}`,
  };
}

/**
 * RFC 5545 §3.1 content line folding at <= 75 UTF-8 octets using `\r\n `,
 * iterating by Unicode code points so multi-byte characters (ș, ț, etc.) are never split.
 */
export function foldIcsLine(line: string): string {
  if (UTF8_ENCODER.encode(line).length <= ICS_MAX_LINE_OCTETS) {
    return line;
  }

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = UTF8_ENCODER.encode(ch).length;
    if (currentBytes + chBytes > ICS_MAX_LINE_OCTETS && current.length > 0) {
      segments.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    segments.push(current);
  }

  return segments.join('\r\n');
}

/**
 * Generates an anonymized RFC 5545 `.ics` calendar string.
 * Privacy invariant: SUMMARY contains ONLY `Ședință #NNN`; NEVER client code, notes, reason, or DESCRIPTION.
 */
export function buildCalendarIcs(
  occurrences: readonly ExpandedOccurrence[],
  clientsById: ReadonlyMap<string, ClientRecord>,
  opts?: { nowUtc?: Date },
): string {
  const nowUtc = opts?.nowUtc ?? new Date();
  const dtstamp = formatUtcStamp(nowUtc);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Terafolio//Calendar//RO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...VTIMEZONE_BUCHAREST,
  ];

  for (const occ of occurrences) {
    if (occ.status === 'anulata') {
      continue;
    }
    const client = clientsById.get(occ.clientId);
    if (!client || client.deletedHlc !== null) {
      continue;
    }

    const icsStatus =
      occ.status === 'confirmata' || occ.status === 'efectuata' ? 'CONFIRMED' : 'TENTATIVE';

    let dtStartLine: string;
    let dtEndLine: string;
    if (occ.tz === DEFAULT_APPOINTMENT_TZ) {
      dtStartLine = `DTSTART;TZID=Europe/Bucharest:${compactDate(occ.effectiveDate)}T${compactTime(occ.startTime)}00`;
      dtEndLine = `DTEND;TZID=Europe/Bucharest:${compactDate(occ.endDate)}T${compactTime(occ.endTime)}00`;
    } else {
      const startUtc = zonedDateTimeToUtc(occ.effectiveDate, occ.startTime, occ.tz);
      const endUtc = zonedDateTimeToUtc(occ.endDate, occ.endTime, occ.tz);
      dtStartLine = `DTSTART:${formatUtcStamp(startUtc)}`;
      dtEndLine = `DTEND:${formatUtcStamp(endUtc)}`;
    }

    lines.push(
      'BEGIN:VEVENT',
      `UID:terafolio-${occ.appointmentId}-${occ.originalDate}@terafolio.local`,
      `DTSTAMP:${dtstamp}`,
      dtStartLine,
      dtEndLine,
      `SUMMARY:Ședință ${formatDossierNumber(client.data.number)}`,
      `STATUS:${icsStatus}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function icsFilename(from: string, to: string): string {
  return `programari-${from}_${to}.ics`;
}
