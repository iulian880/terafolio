import type { ExpandedOccurrence } from '@terafolio/shared';
import { AppointmentCard } from './AppointmentCard';
import type { ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import {
  formatRomanianDayHeading,
  groupOccurrencesByDate,
  isoWeekdayIndex,
  parseIsoDateParts,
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
      <section className="tf-cal-empty" aria-label={t.calendar.emptyTitle}>
        <div className="tf-cal-empty-icon" aria-hidden="true">
          <Icon name="calendar" className="tf-icon-lg" />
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
    <div className="tf-agenda-list">
      {Array.from(grouped.entries()).map(([date, dayOccurrences]) => {
        const isToday = date === todayIso;
        const [year, month, day] = parseIsoDateParts(date);
        const heading = formatRomanianDayHeading(date, todayIso);
        return (
          <section key={date} className="tf-agenda-day" data-today={isToday ? 'true' : undefined}>
            <header className="tf-agenda-day-header">
              <h2
                className="tf-agenda-day-title"
                aria-label={isToday ? heading + ' ' + t.calendar.todayBadge : heading}
              >
                <time dateTime={date} className="tf-agenda-stamp">
                  {day}
                </time>
                <span className="tf-agenda-date">
                  {t.calendar.weekdays[isoWeekdayIndex(date)]}
                  <span>
                    {t.calendar.months[month - 1]?.toLowerCase()}
                    {date.slice(0, 4) !== todayIso.slice(0, 4) ? ' ' + year : ''}
                  </span>
                </span>
                {isToday ? <span className="tf-today-badge">{t.calendar.todayBadge}</span> : null}
              </h2>
              <button
                type="button"
                className="tf-cal-day-add"
                aria-label={`${t.calendar.newAppointment} — ${heading}`}
                onClick={() => onNewAppointment(date)}
              >
                <Icon name="plus" className="tf-icon-sm" />
              </button>
            </header>

            <ul className="tf-agenda-items">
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
