import type { ExpandedOccurrence } from '@dc/shared';
import type { ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import { formatClientDisplay } from './calendar-utils';
import { SwipeAppointment } from './SwipeAppointment';

export function AppointmentClient({ client }: { client: ClientRecord | undefined }) {
  const name = client?.data.displayName?.trim();
  return (
    <span className="dc-appt-client">
      {name && <strong title={name}>{name}</strong>}
      <span>{formatClientDisplay(client)}</span>
    </span>
  );
}

/** "Programată" is what every row in a calendar already means, so only the exceptions are written. */
export function AppointmentStatus({ status }: { status: ExpandedOccurrence['status'] }) {
  if (status === 'programata') return null;
  return (
    <span className="dc-appt-status" data-appt-status={status}>
      {t.calendar.status[status]}
    </span>
  );
}

interface Props {
  occurrence: ExpandedOccurrence;
  client: ClientRecord | undefined;
  onSelectOccurrence: (occ: ExpandedOccurrence) => void;
  onOpenProtocol: (occ: ExpandedOccurrence) => void;
}

export function AppointmentCard({
  occurrence: occ,
  client,
  onSelectOccurrence,
  onOpenProtocol,
}: Props) {
  return (
    <li className="dc-agenda-item">
      <SwipeAppointment occurrence={occ}>
        <button type="button" className="dc-appt-card" onClick={() => onSelectOccurrence(occ)}>
          <span className="dc-appt-time">
            {occ.startTime}–{occ.endTime}
          </span>
          <span className="dc-appt-main">
            <span className="dc-appt-client-row">
              <AppointmentClient client={client} />
              {occ.isRecurring && (
                <span
                  className="dc-appt-repeat"
                  aria-label={t.calendar.recurringBadge}
                  title={t.calendar.recurringBadge}
                >
                  <Icon name="repeat" className="dc-icon-sm" />
                </span>
              )}
            </span>
            {occ.note.trim() && <span className="dc-appt-note">{occ.note.trim()}</span>}
          </span>
          <AppointmentStatus status={occ.status} />
        </button>
        {occ.status === 'efectuata' && (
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
        )}
      </SwipeAppointment>
    </li>
  );
}
