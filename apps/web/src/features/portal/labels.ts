import { addDaysIso, DEFAULT_APPOINTMENT_TZ } from '@terafolio/shared';
import { fmtDateTime } from '../../text/ro';
import { calendarNow } from '../calendar/availability';
import { formatRomanianDayHeading } from '../calendar/calendar-utils';

export const visitLabel = (date: string, time: string) =>
  formatRomanianDayHeading(date) + ' · ' + time;
export const stamp = (time: string) =>
  new Date(time).toLocaleString('ro-RO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: DEFAULT_APPOINTMENT_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
/** „azi, 10:05”, „ieri, 18:20” or the date. */
export function received(time: string) {
  const [date = '', clock = ''] = fmtDateTime(time).split(', ');
  const day = date.split('.').reverse().join('-');
  const { day: today } = calendarNow();
  if (day === today) return 'azi, ' + clock;
  if (day === addDaysIso(today, -1)) return 'ieri, ' + clock;
  return date;
}
