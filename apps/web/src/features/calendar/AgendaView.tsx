import type { ExpandedOccurrence } from '@dc/shared';
import type { ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import {
  formatClientDisplay,
  formatRomanianDayHeading,
  groupOccurrencesByDate,
} from './calendar-utils';

export interface AgendaViewProps {
  occurrences: readonly ExpandedOccurrence[];
  clientsById: ReadonlyMap<string, ClientRecord>;
  todayIso: string;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onOpenProtocol: (occ: ExpandedOccurrence) => void;
  onNewAppointment: (date?: string) => void;
}

export function AgendaView({
  occurrences,
  clientsById,
  todayIso,
  onSelectOccurrence,
  onOpenProtocol,
  onNewAppointment,
}: AgendaViewProps) {
  if (occurrences.length === 0) {
    return (
      <section className="dc-cal-empty" aria-label={t.calendar.emptyTitle}>
        <div className="dc-cal-empty-icon" aria-hidden="true">
          <Icon name="calendar" className="dc-icon-lg" />
        </div>
        <h2>{t.calendar.emptyTitle}</h2>
        <p className="muted">{t.calendar.emptyDescription}</p>
        <Button variant="primary" onPress={() => onNewAppointment()}>
          {t.calendar.emptyCta}
        </Button>
      </section>
    );
  }

  const grouped = groupOccurrencesByDate(occurrences);

  return (
    <div className="dc-agenda-list">
      {Array.from(grouped.entries()).map(([date, dayOccurrences]) => {
        const isToday = date === todayIso;
        return (
          <section
            key={date}
            className="dc-agenda-day"
            data-today={isToday ? 'true' : undefined}
          >
            <header className="dc-agenda-day-header">
              <h2 className="dc-agenda-day-title">
                <span>{formatRomanianDayHeading(date, todayIso)}</span>
                {isToday ? (
                  <span className="dc-today-badge">{t.calendar.todayBadge}</span>
                ) : null}
              </h2>
              <button
                type="button"
                className="dc-cal-day-add"
                aria-label={`${t.calendar.newAppointment} — ${formatRomanianDayHeading(date, todayIso)}`}
                onClick={() => onNewAppointment(date)}
              >
                <Icon name="plus" className="dc-icon-sm" />
              </button>
            </header>

            <ul className="dc-agenda-items">
              {dayOccurrences.map((occ) => {
                const client = clientsById.get(occ.clientId);
                const clientLabel = formatClientDisplay(client);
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
                          <span className="dc-appt-client">{clientLabel}</span>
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
          </section>
        );
      })}
    </div>
  );
}
