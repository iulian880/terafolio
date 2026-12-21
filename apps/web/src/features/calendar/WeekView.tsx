import { useState } from 'react';
import {
  addDaysIso,
  weekBoundsIso,
  type CalendarPreferences,
  type ExpandedOccurrence,
} from '@dc/shared';
import { DEFAULT_CALENDAR } from './availability';
import { AppointmentClient } from './AppointmentCard';
import { SwipeAppointment } from './SwipeAppointment';
import { MoveHandle } from './MoveHandle';
import { canMove, MoveAppointment } from './MoveAppointment';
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
  calendar?: CalendarPreferences;
  todayIso: string;
  occurrences: readonly ExpandedOccurrence[];
  clientsById: ReadonlyMap<string, ClientRecord>;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onNewAppointment: (date: string) => void;
  onMoved: (date: string) => void;
}

export function WeekView({
  anchorDate,
  calendar = DEFAULT_CALENDAR,
  todayIso,
  occurrences,
  clientsById,
  onSelectOccurrence,
  onNewAppointment,
  onMoved,
}: WeekViewProps) {
  const [target, setTarget] = useState('');
  const [move, setMove] = useState<{ occ: ExpandedOccurrence; date: string }>();
  const { start } = weekBoundsIso(anchorDate);
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  const byDate = groupOccurrencesByDate(occurrences);

  return (
    <>
      <div className="dc-week-grid">
        {days.map((dayIso, idx) => {
          const isToday = dayIso === todayIso;
          const [, , dayNum] = parseIsoDateParts(dayIso);
          const dayOccurrences = byDate.get(dayIso) ?? [];
          const weekdayFull = t.calendar.weekdays[idx] ?? '';
          const weekdayShort = t.calendar.weekdaysShort[idx] ?? '';
          const hours = calendar.days[idx];
          const empty = hours ? hours.start + '–' + hours.end : 'Zi liberă';

          return (
            <section
              key={dayIso}
              className="dc-week-day"
              data-week-date={dayIso}
              data-drop-target={target === dayIso || undefined}
              data-today={isToday ? 'true' : undefined}
            >
              <header className="dc-week-day-header">
                <div className="dc-week-day-heading">
                  <span className="dc-week-day-name" aria-label={weekdayFull}>
                    {weekdayShort}
                  </span>
                  <span className="dc-week-day-num">{dayNum}</span>
                  {isToday ? <span className="dc-week-today-pill">{t.calendar.today}</span> : null}
                  {!dayOccurrences.length && <span className="dc-week-free">{empty}</span>}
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
                <p className="dc-week-empty">
                  <span className="sr-only">{t.calendar.emptyDay} </span>
                  {empty}
                </p>
              ) : (
                <ul className="dc-week-items">
                  {dayOccurrences.map((occ) => {
                    const client = clientsById.get(occ.clientId);
                    const key = `${occ.appointmentId}:${occ.originalDate}`;
                    return (
                      <li key={key}>
                        <SwipeAppointment occurrence={occ}>
                          <div className="dc-week-event">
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
                            {canMove(occ) && (
                              <MoveHandle
                                label={
                                  formatRomanianDayHeading(dayIso, todayIso) +
                                  ' · ' +
                                  occ.startTime +
                                  ' · ' +
                                  (client?.data.displayName || client?.data.code || '')
                                }
                                highlight={setTarget}
                                choose={(date) => setMove({ occ, date: date ?? dayIso })}
                              />
                            )}
                          </div>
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
      {move && (
        <MoveAppointment
          occ={move.occ}
          client={clientsById.get(move.occ.clientId)}
          target={move.date}
          close={() => setMove(undefined)}
          moved={onMoved}
        />
      )}
    </>
  );
}
