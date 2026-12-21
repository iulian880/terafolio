import { DEFAULT_APPOINTMENT_TZ, type AppointmentData } from '@dc/shared';
import { describe, expect, it } from 'vitest';
import { checkAvailability } from './availability';

const request: AppointmentData = {
  date: '2027-01-04',
  startTime: '10:00',
  durationMin: 50,
  tz: DEFAULT_APPOINTMENT_TZ,
  clientId: 'am',
  sessionId: null,
  status: 'programata',
  series: null,
  note: '',
  overrides: {},
};
const weekly = { freq: 'weekly', until: null, count: 4 } as const;
function booking(patch: Partial<AppointmentData> = {}) {
  return { id: 'existing', data: { ...request, ...patch } };
}

describe('Verificarea programărilor', () => {
  it('acceptă intervale consecutive și ignoră anulările și neprezentările', () => {
    const result = checkAvailability(request, [
      booking({ startTime: '09:10' }),
      booking({ startTime: '10:50' }),
      booking({ status: 'anulata' }),
      booking({ status: 'neprezentare' }),
    ]);
    expect(result?.conflict).toBeNull();
    expect(result?.endTime).toBe('10:50');
    expect(checkAvailability({ ...request, status: 'anulata' }, [booking()])).toBeNull();
  });

  it('detectează o suprapunere la miezul nopții în ambele direcții', () => {
    const night = { ...request, startTime: '23:45' };
    const morning = { ...request, date: '2027-01-05', startTime: '00:20' };
    expect(checkAvailability(night, [booking(morning)])?.conflict?.startTime).toBe('00:20');
    expect(checkAvailability(morning, [booking(night)])?.conflict?.startTime).toBe('23:45');
  });

  it('respectă data de final, ștergerile și mutările din altă perioadă', () => {
    const bookings = [
      booking({
        series: weekly,
        overrides: {
          '2027-01-04': { hlc: '1', deleted: true },
          '2027-01-11': { hlc: '2', status: 'anulata' },
          '2027-01-25': { hlc: '3', date: '2027-01-11', startTime: '10:45' },
        },
      }),
    ];
    expect(checkAvailability(request, bookings)?.conflict).toBeNull();
    const series = { ...weekly, until: '2027-01-11', count: null };
    expect(checkAvailability({ ...request, series }, bookings)?.conflict?.originalDate).toBe(
      '2027-01-25',
    );
    expect(
      checkAvailability({ ...request, series: { ...series, until: '2027-01-10' } }, bookings)
        ?.conflict,
    ).toBeNull();
  });

  it('exclude doar întâlnirea editată, păstrând celelalte date din serie', () => {
    const bookings = [booking({ series: weekly })];
    const editing = { id: 'existing', originalDate: request.date };
    expect(checkAvailability(request, bookings, editing)?.conflict).toBeNull();
    expect(
      checkAvailability({ ...request, date: '2027-01-11' }, bookings, editing)?.conflict
        ?.originalDate,
    ).toBe('2027-01-11');
    expect(
      checkAvailability({ ...request, series: weekly }, bookings, { id: editing.id })?.conflict,
    ).toBeNull();
  });

  it('păstrează excepțiile la editarea seriei și verifică inclusiv coliziunile interne', () => {
    const bookings = [
      booking({
        series: weekly,
        overrides: {
          '2027-01-11': { hlc: '1', date: request.date, startTime: '10:15' },
        },
      }),
    ];
    const draft = { ...request, series: weekly };
    const result = checkAvailability(draft, bookings, { id: 'existing' });
    expect(result?.conflict).toBeTruthy();
    expect(result?.alternatives.length).toBe(3);
    for (const startTime of result?.alternatives ?? []) {
      expect(
        checkAvailability({ ...draft, startTime }, bookings, { id: 'existing' })?.conflict,
      ).toBeNull();
    }
  });

  it('verifică o excepție mutată după finalul seriei când se editează toate întâlnirile', () => {
    const existing = booking({
      series: weekly,
      overrides: {
        '2027-01-11': { hlc: '1', date: '2027-05-01' },
      },
    });
    const later = { id: 'later', data: { ...request, date: '2027-05-01' } };
    const result = checkAvailability({ ...request, series: weekly }, [existing, later], {
      id: 'existing',
    });
    expect(result?.conflict?.effectiveDate).toBe('2027-05-01');
  });

  it('propune ore viabile pe întreaga serie bilunară și precizează limita seriilor deschise', () => {
    const draft = { ...request, series: { freq: 'biweekly' as const, until: null, count: null } };
    const bookings = [booking({ date: '2027-01-18', startTime: '09:45', durationMin: 120 })];
    const result = checkAvailability(draft, bookings, undefined, 600);
    expect(result?.conflict?.effectiveDate).toBe('2027-01-18');
    expect(result?.checkedThrough).toBe('2028-01-04');
    expect(result?.alternatives).toEqual(['11:45', '12:15', '12:45']);
    expect(checkAvailability(request, [], undefined, 1200)?.alternatives).toEqual([]);
  });
});
