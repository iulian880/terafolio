import { describe, expect, it } from 'vitest';
import type { ExpandedOccurrence } from '@terafolio/shared';
import { placeDay, slotAt, toPoint, weekHours } from './week-layout';

const occ = (startTime: string, endTime: string, endDate = '2027-01-05') =>
  ({ startTime, endTime, effectiveDate: '2027-01-05', endDate }) as ExpandedOccurrence;
const day = { start: '08:30', end: '18:15' };

describe('săptămâna pe ore', () => {
  it('cuprinde programul de lucru și programările din afara lui', () => {
    expect(weekHours([day, null], [])).toEqual({ from: 8, to: 19 });
    expect(weekHours([day], [occ('06:45', '07:35'), occ('20:10', '21:00')])).toEqual({
      from: 6,
      to: 21,
    });
    expect(weekHours([null], [])).toEqual({ from: 8, to: 18 });
    expect(weekHours([day], [occ('23:30', '00:20', '2027-01-06')]).to).toBe(24);
  });
  it('împarte lățimea doar între programările suprapuse', () => {
    const lanes = placeDay([
      occ('12:00', '12:50'),
      occ('09:30', '10:20'),
      occ('09:00', '09:50'),
      occ('10:00', '10:50'),
      occ('10:50', '11:40'),
    ]).map(({ occ: o, lane, of }) => [o.startTime, lane, of]);
    expect(lanes).toEqual([
      ['09:00', 0, 2],
      ['09:30', 1, 2],
      ['10:00', 0, 2],
      ['10:50', 0, 1],
      ['12:00', 0, 1],
    ]);
  });
  it('rotunjește la 5 minute și alege jumătatea de oră de sub cursor', () => {
    expect(toPoint(9 * 60 + 58)).toEqual({ h: 10, m: 0 });
    expect(toPoint(24 * 60)).toEqual({ h: 24, m: 0 });
    expect(slotAt(0, 8, 20)).toBe('08:00');
    expect(slotAt(0.5, 8, 20)).toBe('14:00');
    expect(slotAt(0.55, 8, 20)).toBe('14:30');
    expect(slotAt(1, 8, 20)).toBe('19:30');
    expect(slotAt(-0.1, 8, 20)).toBe('08:00');
  });
});
