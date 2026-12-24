import { describe, expect, it } from 'vitest';
import type { ClientData, ExpandedOccurrence, SessionData } from '@terafolio/shared';
import type { ClientRecord, SessionRecord } from '../local/entities';
import { buildCalendarIcs, defaultIcsRange, foldIcsLine, icsFilename } from './ics-export';
import {
  buildFinancialCsv,
  computeMonthlySummary,
  currentYearMonth,
  escapeCsvCell,
  financialCsvFilename,
  shiftYearMonth,
} from './financial';

function makeClient(
  id: string,
  overrides: Partial<ClientData> = {},
  deletedHlc: string | null = null,
): ClientRecord {
  return {
    kind: 'client',
    id,
    data: {
      number: 1,
      numberProvisional: false,
      code: 'AM',
      displayName: 'Ștefania Marin',
      status: 'activ',
      pinned: false,
      age: 32,
      startDate: '2026-01-01',
      fee: 250,
      frequency: 'saptamanal',
      reason: 'CONFIDENTIAL_REASON_ANXIETATE',
      notes: 'CONFIDENTIAL_CLIENT_NOTES',
      planGoals: 'CONFIDENTIAL_GOALS',
      planApproach: '',
      planEvolution: '',
      planFollowUp: '',
      supervision: false,
      ...overrides,
    },
    fields: {},
    deletedHlc,
    conflicts: [],
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function makeOccurrence(overrides: Partial<ExpandedOccurrence> = {}): ExpandedOccurrence {
  return {
    appointmentId: '11111111-1111-7111-8111-111111111111',
    clientId: 'c1',
    originalDate: '2026-01-15',
    effectiveDate: '2026-01-15',
    startTime: '10:00',
    endTime: '10:50',
    endDate: '2026-01-15',
    tz: 'Europe/Bucharest',
    durationMin: 50,
    status: 'confirmata',
    note: 'CONFIDENTIAL_APPT_NOTE_MEDICATIE',
    isRecurring: false,
    hasOverride: false,
    sessionId: null,
    ...overrides,
  };
}

function makeSession(
  id: string,
  overrides: Partial<SessionData> = {},
  deletedHlc: string | null = null,
): SessionRecord {
  return {
    kind: 'session',
    id,
    data: {
      clientId: 'c1',
      protocolNo: 1,
      protocolProvisional: false,
      sessionNo: 1,
      date: '2026-12-05',
      durationMin: 50,
      therapistName: 'Dr. CONFIDENTIAL_TERAPEUT',
      clientLabel: '#001 · AM',
      q1: 'CONFIDENTIAL_Q1_CLINIC',
      q2: 'CONFIDENTIAL_Q2_CLINIC',
      q3: '',
      q4: '',
      q5: '',
      status: 'finalizata',
      finalizedAt: 1_700_000_000_000,
      editedAfterFinalizeAt: null,
      revisions: [],
      supervision: false,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
      paymentAmount: 250,
      appointmentId: null,
      ...overrides,
    },
    fields: {},
    deletedHlc,
    conflicts: [],
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

describe('ics-export', () => {
  it('computes defaultIcsRange (+3 calendar months) with month-end clamping', () => {
    expect(defaultIcsRange('2026-03-15')).toEqual({
      from: '2026-03-15',
      to: '2026-06-15',
    });
    expect(defaultIcsRange('2026-11-30')).toEqual({
      from: '2026-11-30',
      to: '2027-02-28',
    });
    expect(defaultIcsRange('2027-11-30')).toEqual({
      from: '2027-11-30',
      to: '2028-02-29',
    });
    expect(defaultIcsRange('2026-01-31')).toEqual({
      from: '2026-01-31',
      to: '2026-04-30',
    });
  });

  it('folds lines to <= 75 UTF-8 octets without splitting multi-byte Romanian diacritics', () => {
    const encoder = new TextEncoder();
    const short = 'SUMMARY:Ședință #001';
    expect(foldIcsLine(short)).toBe(short);

    // Construct a string where byte 75 falls inside a 2-byte UTF-8 char ('ș' = 0xC8 0x99).
    const longDiacritics = 'SUMMARY:' + 'a'.repeat(66) + 'șțșțșțșțșț' + 'b'.repeat(40);
    const folded = foldIcsLine(longDiacritics);

    expect(folded).toContain('\r\n ');
    expect(folded).not.toContain('\uFFFD');

    const physicalLines = folded.split('\r\n');
    expect(physicalLines.length).toBeGreaterThan(1);
    for (const part of physicalLines) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }
    // Continuation lines start with single SPACE.
    for (const part of physicalLines.slice(1)) {
      expect(part.startsWith(' ')).toBe(true);
    }
    // RFC 5545 unfolding restores exact original string.
    expect(folded.replace(/\r\n /g, '')).toBe(longDiacritics);
  });

  it('builds RFC 5545 .ics with Europe/Bucharest VTIMEZONE, CRLF, DST dates, excludes canceled/orphans, and leaks zero clinical/client-code data', () => {
    const c1 = makeClient('c1', { number: 1, code: 'AM' });
    const c2 = makeClient('c2', { number: 42, code: 'ZX' });
    const deletedClient = makeClient('c-del', { number: 99, code: 'DL' }, 'hlc-del');
    const clientsById = new Map<string, ClientRecord>([
      [c1.id, c1],
      [c2.id, c2],
      [deletedClient.id, deletedClient],
    ]);

    const occurrences: ExpandedOccurrence[] = [
      // Winter (EET) — confirmata
      makeOccurrence({
        appointmentId: 'appt-winter',
        clientId: 'c1',
        originalDate: '2026-01-15',
        effectiveDate: '2026-01-15',
        startTime: '09:30',
        endTime: '10:20',
        endDate: '2026-01-15',
        status: 'confirmata',
      }),
      // Summer (EEST, across DST) — programata -> TENTATIVE
      makeOccurrence({
        appointmentId: 'appt-summer',
        clientId: 'c2',
        originalDate: '2026-07-20',
        effectiveDate: '2026-07-21',
        startTime: '18:00',
        endTime: '18:50',
        endDate: '2026-07-21',
        status: 'programata',
      }),
      // Non-Bucharest tz fallback to UTC
      makeOccurrence({
        appointmentId: 'appt-utc-fallback',
        clientId: 'c1',
        originalDate: '2026-07-22',
        effectiveDate: '2026-07-22',
        startTime: '12:00',
        endTime: '12:50',
        endDate: '2026-07-22',
        tz: 'Europe/London',
        status: 'efectuata',
      }),
      // Canceled -> MUST be excluded
      makeOccurrence({
        appointmentId: 'appt-canceled',
        clientId: 'c1',
        originalDate: '2026-02-01',
        effectiveDate: '2026-02-01',
        status: 'anulata',
      }),
      // Orphan (missing client) -> MUST be excluded
      makeOccurrence({
        appointmentId: 'appt-orphan',
        clientId: 'missing-client',
        originalDate: '2026-02-02',
        effectiveDate: '2026-02-02',
        status: 'confirmata',
      }),
      // Deleted client -> MUST be excluded
      makeOccurrence({
        appointmentId: 'appt-deleted-client',
        clientId: 'c-del',
        originalDate: '2026-02-03',
        effectiveDate: '2026-02-03',
        status: 'confirmata',
      }),
    ];

    const nowUtc = new Date('2026-12-14T08:30:45.000Z');
    const ics = buildCalendarIcs(occurrences, clientsById, { nowUtc });

    // Strict CRLF line endings (no bare LF)
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');

    // Every line <= 75 UTF-8 octets
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    // VCALENDAR + VTIMEZONE headers
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('PRODID:-//Terafolio//Calendar//RO\r\n');
    expect(ics).toContain('CALSCALE:GREGORIAN\r\n');
    expect(ics).toContain('METHOD:PUBLISH\r\n');
    expect(ics).toContain('BEGIN:VTIMEZONE\r\n');
    expect(ics).toContain('TZID:Europe/Bucharest\r\n');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\n');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\n');
    expect(ics).toContain('END:VTIMEZONE\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');

    // Exactly 3 VEVENTs (winter, summer, utc-fallback)
    const eventCount = (ics.match(/BEGIN:VEVENT\r\n/g) ?? []).length;
    expect(eventCount).toBe(3);

    // Winter event
    expect(ics).toContain('UID:terafolio-appt-winter-2026-01-15@terafolio.local\r\n');
    expect(ics).toContain('DTSTAMP:20261214T083045Z\r\n');
    expect(ics).toContain('DTSTART;TZID=Europe/Bucharest:20260115T093000\r\n');
    expect(ics).toContain('DTEND;TZID=Europe/Bucharest:20260115T102000\r\n');
    expect(ics).toContain('SUMMARY:Ședință #001\r\n');
    expect(ics).toContain('STATUS:CONFIRMED\r\n');

    // Summer event (rescheduled effectiveDate vs originalDate in UID)
    expect(ics).toContain('UID:terafolio-appt-summer-2026-07-20@terafolio.local\r\n');
    expect(ics).toContain('DTSTART;TZID=Europe/Bucharest:20260721T180000\r\n');
    expect(ics).toContain('DTEND;TZID=Europe/Bucharest:20260721T185000\r\n');
    expect(ics).toContain('SUMMARY:Ședință #042\r\n');
    expect(ics).toContain('STATUS:TENTATIVE\r\n');

    // Non-Bucharest tz fallback (Europe/London in July is BST = UTC+1 -> 12:00 local = 11:00Z)
    expect(ics).toContain('DTSTART:20260722T110000Z\r\n');
    expect(ics).toContain('DTEND:20260722T115000Z\r\n');

    // Excluded events absent
    expect(ics).not.toContain('appt-canceled');
    expect(ics).not.toContain('appt-orphan');
    expect(ics).not.toContain('appt-deleted-client');

    // Absolute privacy: zero client code, zero clinical notes/reason, zero DESCRIPTION
    expect(ics).not.toContain('DESCRIPTION:');
    expect(ics).not.toMatch(/\bAM\b/);
    expect(ics).not.toContain('ZX');
    expect(ics).not.toContain('Marin');
    expect(ics).not.toContain('CONFIDENTIAL');
    const summaryLines = ics.split('\r\n').filter((line) => line.startsWith('SUMMARY:'));
    expect(summaryLines).toEqual([
      'SUMMARY:Ședință #001',
      'SUMMARY:Ședință #042',
      'SUMMARY:Ședință #001',
    ]);
  });

  it('formats icsFilename deterministically', () => {
    expect(icsFilename('2026-03-01', '2026-06-01')).toBe('programari-2026-03-01_2026-06-01.ics');
  });
});

describe('financial', () => {
  it('computes currentYearMonth and shifts across year boundaries', () => {
    expect(currentYearMonth('2026-12-14')).toBe('2026-12');
    expect(shiftYearMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftYearMonth('2026-06', -18)).toBe('2024-12');
  });

  it('computes monthly summary with paid/unpaid/pro_bono, method breakdown, sorting, and excludes orphans/deleted', () => {
    const c1 = makeClient('c1', { number: 1, code: 'AM' });
    const c2 = makeClient('c2', { number: 7, code: 'BD' });
    const cDel = makeClient('c-del', { number: 9, code: 'XX' }, 'hlc-del');
    const clientsById = new Map<string, ClientRecord>([
      [c1.id, c1],
      [c2.id, c2],
      [cDel.id, cDel],
    ]);

    const sessions: SessionRecord[] = [
      // Paid cash
      makeSession('s2', {
        clientId: 'c1',
        date: '2026-12-10',
        protocolNo: 12,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 250,
      }),
      // Paid card (earlier date)
      makeSession('s1', {
        clientId: 'c2',
        date: '2026-12-03',
        protocolNo: 5,
        paymentStatus: 'platita',
        paymentMethod: 'card',
        paymentAmount: 300,
      }),
      // Paid transfer (same date as s2, lower protocolNo -> sorts before s2)
      makeSession('s3', {
        clientId: 'c2',
        date: '2026-12-10',
        protocolNo: 10,
        paymentStatus: 'platita',
        paymentMethod: 'transfer',
        paymentAmount: 200,
      }),
      // Paid with unspecified method (null)
      makeSession('s4', {
        clientId: 'c1',
        date: '2026-12-12',
        protocolNo: 15,
        paymentStatus: 'platita',
        paymentMethod: null,
        paymentAmount: 150,
      }),
      // Unpaid (should NOT enter byMethod even if paymentMethod is set)
      makeSession('s5', {
        clientId: 'c1',
        date: '2026-12-14',
        protocolNo: 18,
        paymentStatus: 'neplatita',
        paymentMethod: 'cash',
        paymentAmount: 250,
      }),
      // Pro bono (paymentAmount 250 must NOT enter paidTotal or unpaidTotal or byMethod)
      makeSession('s6', {
        clientId: 'c2',
        date: '2026-12-15',
        protocolNo: 19,
        paymentStatus: 'pro_bono',
        paymentMethod: null,
        paymentAmount: 250,
      }),
      // Different month -> excluded
      makeSession('s-nov', {
        clientId: 'c1',
        date: '2026-11-30',
        protocolNo: 1,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 999,
      }),
      // Deleted session -> excluded
      makeSession(
        's-del',
        {
          clientId: 'c1',
          date: '2026-12-08',
          protocolNo: 8,
          paymentStatus: 'platita',
          paymentMethod: 'cash',
          paymentAmount: 999,
        },
        'hlc-del',
      ),
      // Orphan client -> excluded
      makeSession('s-orphan', {
        clientId: 'missing-client',
        date: '2026-12-09',
        protocolNo: 9,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 999,
      }),
      // Deleted client -> excluded
      makeSession('s-del-client', {
        clientId: 'c-del',
        date: '2026-12-11',
        protocolNo: 11,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 999,
      }),
    ];

    const summary = computeMonthlySummary(sessions, clientsById, '2026-12');

    expect(summary.yearMonth).toBe('2026-12');
    expect(summary.paidTotal).toBe(900);
    expect(summary.paidCount).toBe(4);
    expect(summary.unpaidTotal).toBe(250);
    expect(summary.unpaidCount).toBe(1);
    expect(summary.proBonoCount).toBe(1);
    expect(summary.totalSessions).toBe(6);
    expect(summary.byMethod).toEqual({
      cash: { amount: 250, count: 1 },
      card: { amount: 300, count: 1 },
      transfer: { amount: 200, count: 1 },
      unspecified: { amount: 150, count: 1 },
    });
    expect(summary.rows.map((r) => r.sessionId)).toEqual(['s1', 's3', 's2', 's4', 's5', 's6']);
  });

  it('builds anonymized CSV with UTF-8 BOM, ; separator, CRLF, filtering, and zero client-code/clinical leak', () => {
    const c1 = makeClient('c1', { number: 1, code: 'AM' });
    const c2 = makeClient('c2', { number: 12, code: 'ZX' });
    const clientsById = new Map<string, ClientRecord>([
      [c1.id, c1],
      [c2.id, c2],
    ]);

    const sessions: SessionRecord[] = [
      makeSession('s-unpaid', {
        clientId: 'c1',
        date: '2026-12-10',
        protocolNo: 2,
        paymentStatus: 'neplatita',
        paymentMethod: 'card',
        paymentAmount: 250,
      }),
      makeSession('s-paid', {
        clientId: 'c1',
        date: '2026-12-03',
        protocolNo: 1,
        paymentStatus: 'platita',
        paymentMethod: 'transfer',
        paymentAmount: 250,
      }),
      makeSession('s-probono', {
        clientId: 'c2',
        date: '2026-12-15',
        protocolNo: 3,
        paymentStatus: 'pro_bono',
        paymentMethod: 'cash',
        paymentAmount: 300,
      }),
      makeSession('s-nov', {
        clientId: 'c1',
        date: '2026-11-20',
        protocolNo: 1,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 200,
      }),
      makeSession('s-orphan', {
        clientId: 'missing',
        date: '2026-12-01',
        protocolNo: 1,
        paymentStatus: 'platita',
        paymentMethod: 'cash',
        paymentAmount: 500,
      }),
    ];

    const monthCsv = buildFinancialCsv(sessions, clientsById, { yearMonth: '2026-12' });
    expect(monthCsv.startsWith('\uFEFF')).toBe(true);
    expect(monthCsv.replace(/\r\n/g, '')).not.toContain('\n');

    const lines = monthCsv.slice(1).trimEnd().split('\r\n');
    expect(lines).toEqual([
      'Data;Dosar;Sumă (RON);Status;Metodă',
      '03.12.2026;#001;250;Plătită;Transfer',
      '10.12.2026;#001;250;Neplătită;',
      '15.12.2026;#012;0;Pro bono;',
    ]);

    // Absolute privacy: zero client code, zero clinical text, zero therapist name
    expect(monthCsv).not.toContain('AM');
    expect(monthCsv).not.toContain('Marin');
    expect(monthCsv).not.toContain('ZX');
    expect(monthCsv).not.toContain('CONFIDENTIAL');

    // Filter by clientId (all months)
    const clientCsv = buildFinancialCsv(sessions, clientsById, { clientId: 'c1' });
    const clientLines = clientCsv.slice(1).trimEnd().split('\r\n');
    expect(clientLines).toEqual([
      'Data;Dosar;Sumă (RON);Status;Metodă',
      '20.11.2026;#001;200;Plătită;Cash',
      '03.12.2026;#001;250;Plătită;Transfer',
      '10.12.2026;#001;250;Neplătită;',
    ]);
  });

  it('neutralizes CSV formula injection and quotes special characters', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1+2')).toBe("'+1+2");
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('\t=1')).toBe("'\t=1");
    expect(escapeCsvCell('\r=1')).toBe('"\'\r=1"');
    expect(escapeCsvCell('a;b')).toBe('"a;b"');
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('=1;2')).toBe('"\'=1;2"');
    expect(escapeCsvCell('Plătită')).toBe('Plătită');
  });

  it('formats financialCsvFilename for month, dossier, combined, and full export', () => {
    expect(financialCsvFilename({ yearMonth: '2026-12' })).toBe('financiar-2026-12.csv');
    expect(financialCsvFilename({ dossierNumber: 1 })).toBe('financiar-dosar-001.csv');
    expect(financialCsvFilename({ dossierNumber: 12, yearMonth: '2026-12' })).toBe(
      'financiar-dosar-012-2026-12.csv',
    );
    expect(financialCsvFilename()).toBe('financiar-complet.csv');
  });
});
