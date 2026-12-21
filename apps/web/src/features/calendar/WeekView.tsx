import { addDaysIso, weekBoundsIso, type ExpandedOccurrence } from '@dc/shared';
import { AppointmentClient } from './AppointmentCard';
import { SwipeAppointment } from './SwipeAppointment';
import type { ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import {
  formatRomanianDayHeading,
  groupOccurrencesByDate,
  parseIsoDateParts,
} from './calendar-utils';

export interface WeekViewProps {
  anchorDate: string;
  todayIso: string;
  occurrences: readonly ExpandedOccurrence[];
  clientsById: ReadonlyMap<string, ClientRecord>;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onNewAppointment: (date: string) => void;
}

export function WeekView({
  anchorDate,
  todayIso,
  occurrences,
  clientsById,
  onSelectOccurrence,
  onNewAppointment,
}: WeekViewProps) {
  const { start } = weekBoundsIso(anchorDate);
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  const byDate = groupOccurrencesByDate(occurrences);

  return (
    <div className="dc-week-grid">
      {days.map((dayIso, idx) => {
        const isToday = dayIso === todayIso;
        const [, , dayNum] = parseIsoDateParts(dayIso);
        const dayOccurrences = byDate.get(dayIso) ?? [];
        const weekdayFull = t.calendar.weekdays[idx] ?? '';
        const weekdayShort = t.calendar.weekdaysShort[idx] ?? '';

        return (
          <section key={dayIso} className="dc-week-day" data-today={isToday ? 'true' : undefined}>
            <header className="dc-week-day-header">
              <div className="dc-week-day-heading">
                <span className="dc-week-day-name" aria-label={weekdayFull}>
                  {weekdayShort}
                </span>
                <span className="dc-week-day-num">{dayNum}</span>
                {isToday ? <span className="dc-week-today-pill">{t.calendar.today}</span> : null}
                {!dayOccurrences.length && <span className="dc-week-free">Liber</span>}
              </div>
              <button
                type="button"
                className="dc-cal-day-add"
                aria-label={`${t.calendar.newAppointment} — ${formatRomanianDayHeading(dayIso, todayIso)}`}
                onClick={() => onNewAppointment(dayIso)}
              >
                <Icon name="plus" className="dc-icon-sm" />
              </button>
            </header>

            {dayOccurrences.length === 0 ? (
              <p className="dc-week-empty">{t.calendar.emptyDay}</p>
            ) : (
              <ul className="dc-week-items">
                {dayOccurrences.map((occ) => {
                  const client = clientsById.get(occ.clientId);
                  const key = `${occ.appointmentId}:${occ.originalDate}`;
                  return (
                    <li key={key}>
                      <SwipeAppointment occurrence={occ}>
                        <button
                          type="button"
                          className="dc-week-appt-btn"
                          onClick={() => onSelectOccurrence(occ)}
                        >
                          <span className="dc-week-appt-top">
                            <span className="dc-appt-time">{occ.startTime}</span>
                            {occ.isRecurring ? (
                              <span
                                className="dc-appt-repeat"
                                aria-label={t.calendar.recurringBadge}
                                title={t.calendar.recurringBadge}
                              >
                                <Icon name="repeat" className="dc-icon-sm" />
                              </span>
                            ) : null}
                          </span>
                          <AppointmentClient client={client} />
                          <span className="dc-appt-status" data-appt-status={occ.status}>
                            {t.calendar.status[occ.status]}
                          </span>
                        </button>
                      </SwipeAppointment>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
