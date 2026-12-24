import { monthGridIso, type ExpandedOccurrence } from '@terafolio/shared';
import { AppointmentCard } from './AppointmentCard';
import type { ClientRecord } from '../../local/entities';
import { fmtCount, t } from '../../text/ro';
import { Button } from '../../ui';
import {
  formatRomanianDayHeading,
  groupOccurrencesByDate,
  parseIsoDateParts,
} from './calendar-utils';

export interface MonthViewProps {
  year: number;
  month: number;
  selectedDate: string;
  todayIso: string;
  occurrences: readonly ExpandedOccurrence[];
  clientsById: ReadonlyMap<string, ClientRecord>;
  onSelectDate: (isoDate: string) => void;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onOpenProtocol: (occ: ExpandedOccurrence) => void;
  onNewAppointment: (date: string) => void;
}

export function MonthView({
  year,
  month,
  selectedDate,
  todayIso,
  occurrences,
  clientsById,
  onSelectDate,
  onSelectOccurrence,
  onOpenProtocol,
  onNewAppointment,
}: MonthViewProps) {
  const gridDates = monthGridIso(year, month);
  const byDate = groupOccurrencesByDate(occurrences);
  const selectedOccurrences = byDate.get(selectedDate) ?? [];
  const selectedIsToday = selectedDate === todayIso;

  return (
    <div className="tf-month-layout">
      <div className="tf-month-calendar">
        <div className="tf-month-weekdays" aria-hidden="true">
          {t.calendar.weekdaysShort.map((label) => (
            <span key={label} className="tf-month-weekday">
              {label}
            </span>
          ))}
        </div>

        <div className="tf-month-grid">
          {gridDates.map((dayIso) => {
            const [cellYear, cellMonth, cellDay] = parseIsoDateParts(dayIso);
            const isOutside = cellYear !== year || cellMonth !== month;
            const isToday = dayIso === todayIso;
            const isSelected = dayIso === selectedDate;
            const dayItems = byDate.get(dayIso) ?? [];
            const count = dayItems.length;
            const ariaLabel =
              count > 0
                ? `${formatRomanianDayHeading(dayIso, todayIso)}, ${fmtCount(count, 'programare', 'programări')}`
                : formatRomanianDayHeading(dayIso, todayIso);

            return (
              <button
                key={dayIso}
                type="button"
                className="tf-month-cell"
                data-date={dayIso}
                data-outside={isOutside ? 'true' : undefined}
                data-today={isToday ? 'true' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                onClick={() => onSelectDate(dayIso)}
              >
                <span className="tf-month-day-num" aria-hidden="true">
                  {cellDay}
                </span>
                {count > 0 && (
                  <span className="tf-month-count" aria-hidden="true">
                    {count}
                  </span>
                )}
                {count > 0 && (
                  <span className="month-items" aria-hidden="true">
                    {dayItems.slice(0, count > 3 ? 2 : 3).map((occ) => {
                      const client = clientsById.get(occ.clientId)?.data;
                      return (
                        <span
                          key={occ.appointmentId + occ.originalDate}
                          data-appt-status={occ.status}
                        >
                          <b>{occ.startTime}</b> {client?.displayName?.trim() || client?.code}
                        </span>
                      );
                    })}
                    {count > 3 && <span className="month-rest">încă {count - 2}</span>}
                  </span>
                )}
                <span className="sr-only">{ariaLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      <aside
        className="tf-month-detail"
        aria-label={formatRomanianDayHeading(selectedDate, todayIso)}
      >
        <header className="tf-month-detail-header">
          <h2 className="tf-month-detail-title">
            <span>{formatRomanianDayHeading(selectedDate, todayIso)}</span>
            {selectedIsToday ? (
              <span className="tf-today-badge">{t.calendar.todayBadge}</span>
            ) : null}
          </h2>
          <Button variant="secondary" size="sm" onPress={() => onNewAppointment(selectedDate)}>
            {t.calendar.newAppointment}
          </Button>
        </header>

        {selectedOccurrences.length === 0 ? (
          <p className="muted tf-month-detail-empty">{t.calendar.emptyDay}</p>
        ) : (
          <ul className="tf-agenda-items">
            {selectedOccurrences.map((occ) => (
              <AppointmentCard
                key={occ.appointmentId + ':' + occ.originalDate}
                occurrence={occ}
                client={clientsById.get(occ.clientId)}
                onSelectOccurrence={onSelectOccurrence}
                onOpenProtocol={onOpenProtocol}
              />
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
