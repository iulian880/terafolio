import { monthGridIso, type ExpandedOccurrence } from '@dc/shared';
import type { ClientRecord } from '../../local/entities';
import { fmtCount, t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import {
  formatClientDisplay,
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
    <div className="dc-month-layout">
      <div className="dc-month-calendar">
        <div className="dc-month-weekdays" aria-hidden="true">
          {t.calendar.weekdaysShort.map((label) => (
            <span key={label} className="dc-month-weekday">
              {label}
            </span>
          ))}
        </div>

        <div className="dc-month-grid">
          {gridDates.map((dayIso) => {
            const [cellYear, cellMonth, cellDay] = parseIsoDateParts(dayIso);
            const isOutside = cellYear !== year || cellMonth !== month;
            const isToday = dayIso === todayIso;
            const isSelected = dayIso === selectedDate;
            const count = byDate.get(dayIso)?.length ?? 0;
            const ariaLabel =
              count > 0
                ? `${formatRomanianDayHeading(dayIso, todayIso)}, ${fmtCount(count, 'programare', 'programări')}`
                : formatRomanianDayHeading(dayIso, todayIso);

            return (
              <button
                key={dayIso}
                type="button"
                className="dc-month-cell"
                data-date={dayIso}
                data-outside={isOutside ? 'true' : undefined}
                data-today={isToday ? 'true' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                aria-pressed={isSelected}
                onClick={() => onSelectDate(dayIso)}
              >
                <span className="dc-month-day-num" aria-hidden="true">
                  {cellDay}
                </span>
                {count > 0 ? (
                  <span className="dc-month-count" aria-hidden="true">
                    {count}
                  </span>
                ) : null}
                <span className="sr-only">{ariaLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      <aside
        className="dc-month-detail"
        aria-label={formatRomanianDayHeading(selectedDate, todayIso)}
      >
        <header className="dc-month-detail-header">
          <h2 className="dc-month-detail-title">
            <span>{formatRomanianDayHeading(selectedDate, todayIso)}</span>
            {selectedIsToday ? (
              <span className="dc-today-badge">{t.calendar.todayBadge}</span>
            ) : null}
          </h2>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => onNewAppointment(selectedDate)}
          >
            {t.calendar.newAppointment}
          </Button>
        </header>

        {selectedOccurrences.length === 0 ? (
          <p className="muted dc-month-detail-empty">{t.calendar.emptyDay}</p>
        ) : (
          <ul className="dc-agenda-items">
            {selectedOccurrences.map((occ) => {
              const client = clientsById.get(occ.clientId);
              const key = `${occ.appointmentId}:${occ.originalDate}`;
              return (
                <li key={key} className="dc-agenda-item">
                  <button
                    type="button"
                    className="dc-appt-card"
                    onClick={() => onSelectOccurrence(occ)}
                  >
                    <span className="dc-appt-time">
                      {occ.startTime}–{occ.endTime}
                    </span>
                    <span className="dc-appt-main">
                      <span className="dc-appt-client-row">
                        <span className="dc-appt-client">{formatClientDisplay(client)}</span>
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
                      {occ.note.trim() ? (
                        <span className="dc-appt-note">{occ.note.trim()}</span>
                      ) : null}
                    </span>
                    <span className="dc-appt-status" data-appt-status={occ.status}>
                      {t.calendar.status[occ.status]}
                    </span>
                  </button>

                  {occ.status === 'efectuata' ? (
                    <div className="dc-appt-quick-protocol">
                      <button
                        type="button"
                        className="dc-appt-protocol-btn"
                        onClick={() => onOpenProtocol(occ)}
                      >
                        <Icon name="fileText" className="dc-icon-sm" />
                        <span>{t.calendar.actions.openProtocol}</span>
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>
  );
}
