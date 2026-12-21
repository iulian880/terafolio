import { useEffect, useState, type MouseEvent } from 'react';
import {
  addDaysIso,
  weekBoundsIso,
  type CalendarPreferences,
  type ExpandedOccurrence,
} from '@dc/shared';
import { calendarNow, DEFAULT_CALENDAR } from './availability';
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
import { placeDay, slotAt, toMinutes, toPoint, weekHours, type Point } from './week-layout';
import './week.css';

const at = (start: Point) => ({ 'data-h': start.h, 'data-m': start.m });
const span = (start: Point, end: Point) => ({ ...at(start), 'data-eh': end.h, 'data-em': end.m });

export interface WeekViewProps {
  anchorDate: string;
  calendar?: CalendarPreferences;
  todayIso: string;
  occurrences: readonly ExpandedOccurrence[];
  clientsById: ReadonlyMap<string, ClientRecord>;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onNewAppointment: (date: string, startTime?: string) => void;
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
  const { from, to } = weekHours(
    calendar.days,
    days.flatMap((day) => byDate.get(day) ?? []),
  );
  const [ghost, setGhost] = useState<{ date: string; time: string }>();
  const [now, setNow] = useState(() => calendarNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(calendarNow()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  /** Only the empty part of a day answers; appointments keep their own clicks. */
  const slotUnder = (event: MouseEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return undefined;
    const box = event.currentTarget.getBoundingClientRect();
    return slotAt((event.clientY - box.top) / box.height, from, to);
  };

  return (
    <>
      <div className="dc-week-grid" data-from={from} data-to={to}>
        <div className="dc-week-axis" aria-hidden="true">
          {Array.from({ length: to - from }, (_, i) => (
            <span key={i} {...at({ h: from + i, m: 0 })}>
              {String(from + i).padStart(2, '0')}:00
            </span>
          ))}
        </div>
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
              data-off={!hours || undefined}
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

              {/* The pointer picks a free half hour here; the keyboard uses the + button above. */}
              <div
                className="dc-week-body"
                onMouseMove={(event) => {
                  const time = slotUnder(event);
                  if (time !== ghost?.time || dayIso !== ghost?.date)
                    setGhost(time ? { date: dayIso, time } : undefined);
                }}
                onMouseLeave={() => setGhost(undefined)}
                onClick={(event) => {
                  const time = slotUnder(event);
                  if (time) onNewAppointment(dayIso, time);
                }}
              >
                {hours && (
                  <span
                    className="dc-week-open"
                    aria-hidden="true"
                    {...span(toPoint(toMinutes(hours.start)), toPoint(toMinutes(hours.end)))}
                  />
                )}
                {ghost?.date === dayIso && (
                  <span
                    className="dc-week-ghost"
                    aria-hidden="true"
                    {...at(toPoint(toMinutes(ghost.time)))}
                  >
                    + {ghost.time}
                  </span>
                )}
                {isToday && now.minute >= from * 60 && now.minute < to * 60 && (
                  <span className="dc-week-now" aria-hidden="true" {...at(toPoint(now.minute))} />
                )}
                {dayOccurrences.length === 0 ? (
                  <p className="dc-week-empty">
                    <span className="sr-only">{t.calendar.emptyDay} </span>
                    {empty}
                  </p>
                ) : (
                  <ul className="dc-week-items">
                    {placeDay(dayOccurrences).map(({ occ, start, end, lane, of }) => {
                      const client = clientsById.get(occ.clientId);
                      const key = `${occ.appointmentId}:${occ.originalDate}`;
                      return (
                        <li
                          key={key}
                          {...span(start, end)}
                          data-lane={lane}
                          data-lanes={of}
                          data-appt-status={occ.status}
                        >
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
              </div>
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
