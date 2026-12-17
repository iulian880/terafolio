import type { ExpandedOccurrence } from '@dc/shared';
import { AppointmentCard } from './AppointmentCard';
import type { ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { formatRomanianDayHeading, groupOccurrencesByDate } from './calendar-utils';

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
          <section key={date} className="dc-agenda-day" data-today={isToday ? 'true' : undefined}>
            <header className="dc-agenda-day-header">
              <h2 className="dc-agenda-day-title">
                <span>{formatRomanianDayHeading(date, todayIso)}</span>
                {isToday ? <span className="dc-today-badge">{t.calendar.todayBadge}</span> : null}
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
              {dayOccurrences.map((occ) => (
                <AppointmentCard
                  key={occ.appointmentId + ':' + occ.originalDate}
                  occurrence={occ}
                  client={clientsById.get(occ.clientId)}
                  onSelectOccurrence={onSelectOccurrence}
                  onOpenProtocol={onOpenProtocol}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
