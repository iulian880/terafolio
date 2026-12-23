import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_STATUSES,
  AppointmentDataSchema,
  AppointmentOverrideSchema,
  AppointmentSeriesSchema,
  AppointmentStatusSchema,
  DEFAULT_APPOINTMENT_TZ,
  ENTITY_KINDS,
  EntityKindSchema,
  LONG_TEXT_FIELDS,
  LocalTimeSchema,
  RECURRENCE_FREQS,
  RecurrenceFreqSchema,
  addDaysIso,
  addMinutesToLocalTime,
  compareIsoDate,
  createRecordPayloadSchema,
  daysBetweenIso,
  expandAppointmentOccurrences,
  monthBoundsIso,
  monthGridIso,
  uuid7,
  weekBoundsIso,
  zonedDateTimeToUtc,
  type AnyRecordPayload,
  type AppointmentData,
  type AppointmentOverride,
  type AppointmentSeries,
  type AppointmentStatus,
  type EntityDataMap,
  type ExpandedOccurrence,
  type RecurrenceFreq,
  type RecordPayload,
} from '../src/index.js';

function makeAppointment(overrides: Partial<AppointmentData> = {}): AppointmentData {
  return {
    clientId: uuid7(),
    date: '2026-05-04',
    startTime: '10:00',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'programata',
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
    ...overrides,
  };
}

describe('domain/appointment schemas', () => {
  it('validates status and recurrence frequency enums and default timezone', () => {
    expect([...APPOINTMENT_STATUSES]).toEqual([
      'programata',
      'confirmata',
      'efectuata',
      'anulata',
      'neprezentare',
    ]);
    for (const status of APPOINTMENT_STATUSES) {
      const parsed: AppointmentStatus = AppointmentStatusSchema.parse(status);
      expect(parsed).toBe(status);
    }
    expect(AppointmentStatusSchema.safeParse('finalizata').success).toBe(false);

    expect([...RECURRENCE_FREQS]).toEqual(['weekly', 'biweekly']);
    for (const freq of RECURRENCE_FREQS) {
      const parsed: RecurrenceFreq = RecurrenceFreqSchema.parse(freq);
      expect(parsed).toBe(freq);
    }
    expect(RecurrenceFreqSchema.safeParse('monthly').success).toBe(false);

    expect(DEFAULT_APPOINTMENT_TZ).toBe('Europe/Bucharest');
  });

  it('validates LocalTimeSchema (HH:mm 00:00..23:59)', () => {
    expect(LocalTimeSchema.parse('00:00')).toBe('00:00');
    expect(LocalTimeSchema.parse('09:30')).toBe('09:30');
    expect(LocalTimeSchema.parse('18:00')).toBe('18:00');
    expect(LocalTimeSchema.parse('23:59')).toBe('23:59');

    expect(LocalTimeSchema.safeParse('24:00').success).toBe(false);
    expect(LocalTimeSchema.safeParse('9:30').success).toBe(false);
    expect(LocalTimeSchema.safeParse('10:60').success).toBe(false);
    expect(LocalTimeSchema.safeParse('10:00:00').success).toBe(false);
    expect(LocalTimeSchema.safeParse('').success).toBe(false);
  });

  it('validates AppointmentSeriesSchema and AppointmentOverrideSchema', () => {
    const series: AppointmentSeries = { freq: 'weekly', until: '2026-12-31', count: 20 };
    expect(AppointmentSeriesSchema.parse(series)).toEqual(series);
    expect(AppointmentSeriesSchema.parse({ freq: 'biweekly', until: null, count: null })).toEqual({
      freq: 'biweekly',
      until: null,
      count: null,
    });

    expect(
      AppointmentSeriesSchema.safeParse({ freq: 'weekly', until: '2026-02-30', count: null })
        .success,
    ).toBe(false);
    expect(
      AppointmentSeriesSchema.safeParse({ freq: 'weekly', until: null, count: 0 }).success,
    ).toBe(false);
    expect(
      AppointmentSeriesSchema.safeParse({ freq: 'weekly', until: null, count: 261 }).success,
    ).toBe(false);

    const override: AppointmentOverride = {
      status: 'confirmata',
      date: '2026-05-05',
      startTime: '11:30',
      durationMin: 60,
      note: 'Mutată la cerere',
      sessionId: uuid7(),
      hlc: '1700000000000:0:dev1',
    };
    expect(AppointmentOverrideSchema.parse(override)).toEqual(override);
    expect(AppointmentOverrideSchema.parse({ hlc: '1700000000000:0:dev1' })).toEqual({
      hlc: '1700000000000:0:dev1',
    });
    expect(AppointmentOverrideSchema.safeParse({ status: 'anulata' }).success).toBe(false);
    expect(AppointmentOverrideSchema.safeParse({ hlc: '' }).success).toBe(false);
    expect(AppointmentOverrideSchema.safeParse({ hlc: '1:0:d', durationMin: 9 }).success).toBe(
      false,
    );
    expect(AppointmentOverrideSchema.safeParse({ hlc: '1:0:d', durationMin: 241 }).success).toBe(
      false,
    );
    expect(
      AppointmentOverrideSchema.safeParse({ hlc: '1:0:d', note: 'a'.repeat(5001) }).success,
    ).toBe(false);
  });

  it('validates AppointmentDataSchema including default tz and bounds', () => {
    const base = makeAppointment();
    expect(AppointmentDataSchema.parse(base)).toEqual(base);

    const withoutTz = {
      clientId: base.clientId,
      date: base.date,
      startTime: base.startTime,
      durationMin: base.durationMin,
      status: base.status,
      note: base.note,
      series: null,
      overrides: {},
      sessionId: null,
    };
    expect(AppointmentDataSchema.parse(withoutTz).tz).toBe('Europe/Bucharest');

    expect(AppointmentDataSchema.safeParse({ ...base, clientId: 'invalid' }).success).toBe(false);
    expect(AppointmentDataSchema.safeParse({ ...base, durationMin: 9 }).success).toBe(false);
    expect(AppointmentDataSchema.safeParse({ ...base, durationMin: 241 }).success).toBe(false);
    expect(AppointmentDataSchema.safeParse({ ...base, note: 'x'.repeat(5001) }).success).toBe(
      false,
    );
    expect(
      AppointmentDataSchema.safeParse({
        ...base,
        overrides: { '2026-02-31': { hlc: '1:0:d', status: 'anulata' } },
      }).success,
    ).toBe(false);
  });

  it('extends ENTITY_KINDS, EntityDataMap, AnyRecordPayload, and LONG_TEXT_FIELDS', () => {
    expect([...ENTITY_KINDS]).toEqual([
      'profile',
      'client',
      'session',
      'appointment',
      'scale',
      'document',
      'receipt',
    ]);
    expect(EntityKindSchema.parse('appointment')).toBe('appointment');
    expect(LONG_TEXT_FIELDS.appointment).toEqual(['note']);

    const apptRecord: RecordPayload<EntityDataMap['appointment'], 'appointment'> = {
      kind: 'appointment',
      id: uuid7(),
      data: makeAppointment(),
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 1,
    };
    const anyRecord: AnyRecordPayload = apptRecord;
    expect(anyRecord.kind).toBe('appointment');
    const ApptRecordSchema = createRecordPayloadSchema(AppointmentDataSchema);
    expect(ApptRecordSchema.parse(apptRecord)).toEqual(apptRecord);
  });
});

describe('domain/recurrence calendar utilities', () => {
  it('compareIsoDate, addDaysIso, and daysBetweenIso handle leap years and month boundaries', () => {
    expect(compareIsoDate('2026-01-01', '2026-01-02')).toBeLessThan(0);
    expect(compareIsoDate('2026-01-02', '2026-01-02')).toBe(0);
    expect(compareIsoDate('2026-01-03', '2026-01-02')).toBeGreaterThan(0);

    expect(addDaysIso('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDaysIso('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysIso('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDaysIso('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysIso('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDaysIso('2026-10-24', 2)).toBe('2026-10-26');

    expect(daysBetweenIso('2026-03-01', '2026-03-08')).toBe(7);
    expect(daysBetweenIso('2026-03-08', '2026-03-01')).toBe(-7);
    expect(daysBetweenIso('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetweenIso('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('addMinutesToLocalTime handles same-day and midnight rollover', () => {
    expect(addMinutesToLocalTime('2026-05-04', '09:30', 50)).toEqual({
      endDate: '2026-05-04',
      endTime: '10:20',
    });
    expect(addMinutesToLocalTime('2026-05-04', '23:30', 50)).toEqual({
      endDate: '2026-05-05',
      endTime: '00:20',
    });
    expect(addMinutesToLocalTime('2026-12-31', '23:00', 60)).toEqual({
      endDate: '2027-01-01',
      endTime: '00:00',
    });
  });

  it('weekBoundsIso computes Monday–Sunday ISO 8601 week including Monday and Sunday edge cases', () => {
    // 2026-05-04 is Monday, 2026-05-10 is Sunday
    expect(weekBoundsIso('2026-05-04')).toEqual({ start: '2026-05-04', end: '2026-05-10' });
    expect(weekBoundsIso('2026-05-06')).toEqual({ start: '2026-05-04', end: '2026-05-10' });
    expect(weekBoundsIso('2026-05-10')).toEqual({ start: '2026-05-04', end: '2026-05-10' });
    // Year boundary: 2026-01-01 is Thursday -> week starts Mon 2025-12-29, ends Sun 2026-01-04
    expect(weekBoundsIso('2026-01-01')).toEqual({ start: '2025-12-29', end: '2026-01-04' });
  });

  it('monthBoundsIso and monthGridIso handle leap and non-leap February', () => {
    expect(monthBoundsIso(2024, 2)).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(monthBoundsIso(2026, 2)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthBoundsIso(2026, 12)).toEqual({ start: '2026-12-01', end: '2026-12-31' });

    // Feb 2021: Mon 2021-02-01 .. Sun 2021-02-28 -> exact 28-day grid (4 weeks)
    const feb2021 = monthGridIso(2021, 2);
    expect(feb2021.length).toBe(28);
    expect(feb2021[0]).toBe('2021-02-01');
    expect(feb2021[feb2021.length - 1]).toBe('2021-02-28');

    // Feb 2024 (leap): Thu 2024-02-01 .. Thu 2024-02-29 -> Mon 2024-01-29 .. Sun 2024-03-03 (35 days)
    const feb2024 = monthGridIso(2024, 2);
    expect(feb2024.length % 7).toBe(0);
    expect(feb2024.length).toBe(35);
    expect(feb2024[0]).toBe('2024-01-29');
    expect(feb2024[feb2024.length - 1]).toBe('2024-03-03');
    expect(feb2024).toContain('2024-02-29');

    // Feb 2026 (non-leap): Sun 2026-02-01 .. Sat 2026-02-28 -> Mon 2026-01-26 .. Sun 2026-03-01 (35 days)
    const feb2026 = monthGridIso(2026, 2);
    expect(feb2026.length % 7).toBe(0);
    expect(feb2026.length).toBe(35);
    expect(feb2026[0]).toBe('2026-01-26');
    expect(feb2026[feb2026.length - 1]).toBe('2026-03-01');
    expect(feb2026).not.toContain('2026-02-29');
  });
});

describe('domain/recurrence zonedDateTimeToUtc (Europe/Bucharest DST)', () => {
  it('converts standard winter (EET UTC+2) and summer (EEST UTC+3) times', () => {
    expect(zonedDateTimeToUtc('2026-01-15', '10:00').toISOString()).toBe(
      '2026-01-15T08:00:00.000Z',
    );
    expect(zonedDateTimeToUtc('2026-07-15', '10:00').toISOString()).toBe(
      '2026-07-15T07:00:00.000Z',
    );
  });

  it('handles spring-forward DST transition (2026-03-29 03:00->04:00)', () => {
    expect(zonedDateTimeToUtc('2026-03-29', '02:30').toISOString()).toBe(
      '2026-03-29T00:30:00.000Z',
    );
    expect(zonedDateTimeToUtc('2026-03-29', '10:00').toISOString()).toBe(
      '2026-03-29T07:00:00.000Z',
    );
    // Non-existent hour 03:30 advances deterministically +1h to 04:30 EEST (01:30Z)
    expect(zonedDateTimeToUtc('2026-03-29', '03:30').toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
  });

  it('handles fall-back DST transition (2026-10-25 04:00->03:00)', () => {
    expect(zonedDateTimeToUtc('2026-10-25', '10:00').toISOString()).toBe(
      '2026-10-25T08:00:00.000Z',
    );
    // Ambiguous hour 03:30 resolves deterministically to first offset (EEST UTC+3 -> 00:30Z)
    expect(zonedDateTimeToUtc('2026-10-25', '03:30').toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
  });
});

describe('domain/recurrence expandAppointmentOccurrences', () => {
  it('returns empty array when rangeStart > rangeEnd', () => {
    const appt = makeAppointment();
    expect(expandAppointmentOccurrences(uuid7(), appt, '2026-05-10', '2026-05-01')).toEqual([]);
  });

  it('expands single appointment with and without override', () => {
    const apptId = uuid7();
    const sessionId = uuid7();
    const appt = makeAppointment({
      date: '2026-05-04',
      startTime: '10:00',
      durationMin: 50,
      note: 'Inițială',
    });

    const single = expandAppointmentOccurrences(apptId, appt, '2026-05-01', '2026-05-31');
    expect(single).toHaveLength(1);
    const expected: ExpandedOccurrence = {
      appointmentId: apptId,
      clientId: appt.clientId,
      originalDate: '2026-05-04',
      effectiveDate: '2026-05-04',
      startTime: '10:00',
      endTime: '10:50',
      endDate: '2026-05-04',
      tz: 'Europe/Bucharest',
      durationMin: 50,
      status: 'programata',
      note: 'Inițială',
      isRecurring: false,
      hasOverride: false,
      sessionId: null,
    };
    expect(single[0]).toEqual(expected);

    // Out of range
    expect(expandAppointmentOccurrences(apptId, appt, '2026-05-05', '2026-05-31')).toEqual([]);

    // Override moves single appointment into another range and sets sessionId
    const moved = makeAppointment({
      date: '2026-05-04',
      overrides: {
        '2026-05-04': {
          date: '2026-05-12',
          startTime: '14:00',
          durationMin: 60,
          status: 'confirmata',
          note: 'Mutată',
          sessionId,
          hlc: '1:0:dev',
        },
      },
    });
    expect(expandAppointmentOccurrences(apptId, moved, '2026-05-01', '2026-05-10')).toEqual([]);
    const inMovedRange = expandAppointmentOccurrences(apptId, moved, '2026-05-11', '2026-05-15');
    expect(inMovedRange).toHaveLength(1);
    expect(inMovedRange[0]).toMatchObject({
      originalDate: '2026-05-04',
      effectiveDate: '2026-05-12',
      startTime: '14:00',
      endTime: '15:00',
      status: 'confirmata',
      note: 'Mutată',
      hasOverride: true,
      sessionId,
    });
  });

  it('expands weekly and biweekly series respecting until and count', () => {
    const apptId = uuid7();
    const weeklyUntil = makeAppointment({
      date: '2026-03-15',
      startTime: '10:00',
      series: { freq: 'weekly', until: '2026-04-05', count: null },
    });
    // Crosses DST on 2026-03-29; local wall time remains 10:00 every Sunday
    const occs = expandAppointmentOccurrences(apptId, weeklyUntil, '2026-03-01', '2026-04-30');
    expect(occs.map((o) => o.effectiveDate)).toEqual([
      '2026-03-15',
      '2026-03-22',
      '2026-03-29',
      '2026-04-05',
    ]);
    expect(occs.every((o) => o.startTime === '10:00' && o.isRecurring)).toBe(true);

    const biweeklyCount = makeAppointment({
      date: '2026-05-04',
      series: { freq: 'biweekly', until: null, count: 3 },
    });
    const bw = expandAppointmentOccurrences(apptId, biweeklyCount, '2026-05-01', '2026-12-31');
    expect(bw.map((o) => o.effectiveDate)).toEqual(['2026-05-04', '2026-05-18', '2026-06-01']);

    // Both until and count: tighter bound wins
    const both = makeAppointment({
      date: '2026-05-04',
      series: { freq: 'weekly', until: '2026-05-20', count: 10 },
    });
    expect(
      expandAppointmentOccurrences(apptId, both, '2026-05-01', '2026-06-30').map(
        (o) => o.effectiveDate,
      ),
    ).toEqual(['2026-05-04', '2026-05-11', '2026-05-18']);
  });

  it('handles overrides moving occurrences INTO and OUT OF the requested range without duplicates', () => {
    const apptId = uuid7();
    // Weekly Mondays starting 2026-05-04: 04, 11, 18, 25, 06-01
    // Query range: 2026-05-11 .. 2026-05-24 (regularly contains 11 and 18)
    // - 2026-05-04 (outside) moved INTO range to 2026-05-12
    // - 2026-05-18 (inside) moved OUT OF range to 2026-05-27
    // - 2026-05-25 (outside) moved INTO range to 2026-05-11 at 09:00 (earlier than 10:00)
    // - 2026-05-05 (not a valid series date!) ignored even if present in overrides
    const appt = makeAppointment({
      date: '2026-05-04',
      startTime: '10:00',
      series: { freq: 'weekly', until: '2026-06-01', count: null },
      overrides: {
        '2026-05-04': { date: '2026-05-12', hlc: '1:0:d' },
        '2026-05-18': { date: '2026-05-27', hlc: '2:0:d' },
        '2026-05-25': { date: '2026-05-11', startTime: '09:00', hlc: '3:0:d' },
        '2026-05-05': { date: '2026-05-13', hlc: '4:0:d' },
      },
    });

    const result = expandAppointmentOccurrences(apptId, appt, '2026-05-11', '2026-05-24');
    expect(
      result.map((o) => ({
        originalDate: o.originalDate,
        effectiveDate: o.effectiveDate,
        startTime: o.startTime,
        hasOverride: o.hasOverride,
      })),
    ).toEqual([
      {
        originalDate: '2026-05-25',
        effectiveDate: '2026-05-11',
        startTime: '09:00',
        hasOverride: true,
      },
      {
        originalDate: '2026-05-11',
        effectiveDate: '2026-05-11',
        startTime: '10:00',
        hasOverride: false,
      },
      {
        originalDate: '2026-05-04',
        effectiveDate: '2026-05-12',
        startTime: '10:00',
        hasOverride: true,
      },
    ]);
  });

  it('jumps in O(1) for series starting years in the past and allows override sessionId: null', () => {
    const apptId = uuid7();
    const baseSessionId = uuid7();
    const appt = makeAppointment({
      date: '2010-01-04', // Monday
      startTime: '10:00',
      sessionId: baseSessionId,
      series: { freq: 'weekly', until: null, count: null },
      overrides: {
        '2026-05-04': { sessionId: null, hlc: '1:0:d' },
      },
    });

    const result = expandAppointmentOccurrences(apptId, appt, '2026-05-01', '2026-05-15');
    expect(result.map((o) => o.effectiveDate)).toEqual(['2026-05-04', '2026-05-11']);
    expect(result[0]?.sessionId).toBeNull();
    expect(result[1]?.sessionId).toBe(baseSessionId);
  });
});
