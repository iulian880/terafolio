import { useMemo, useState } from 'react';
import { addDaysIso } from '@terafolio/shared';
import { hasReminder, markReminder } from '../../local/appointments';
import {
  selectAppointment,
  selectAppointments,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { Button, Icon, toast } from '../../ui';
import { reminderText, whatsAppLink } from '../calendar/AppointmentExtras';
import { collectOccurrencesInRange } from '../calendar/calendar-utils';

const weekday = new Intl.DateTimeFormat('ro-RO', { weekday: 'long', timeZone: 'UTC' });
const SHOWN = 4;
/** Before a free weekend the next working day is still worth a message. */
const DAYS_AHEAD = 3;

/** One tap for each client seen tomorrow. The app never knows who receives the message. */
export function Reminders({
  today,
  clients,
  who,
}: {
  today: string;
  clients: Map<string, ClientRecord>;
  who: (clientId: string) => string | undefined;
}) {
  const records = useEntities((state) => state.records);
  // Rows stay in place while they are being worked through, even after the last one.
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const ahead = collectOccurrencesInRange(
      selectAppointments({ records }),
      clients,
      addDaysIso(today, 1),
      addDaysIso(today, DAYS_AHEAD),
    ).filter((o) => o.status === 'programata' || o.status === 'confirmata');
    return ahead
      .filter((o) => o.effectiveDate === ahead[0]?.effectiveDate)
      .map((o) => ({ o, done: hasReminder(selectAppointment({ records }, o.appointmentId), o) }));
  }, [records, clients, today]);
  const day = rows[0]?.o.effectiveDate;
  if (!day) return null;
  const done = rows.filter((row) => row.done).length;
  const open = busy || done < rows.length;
  const count = done + ' din ' + rows.length;
  return (
    <section className="day-reminders" aria-labelledby="day-reminders-title">
      <div className="day-heading">
        <h2 id="day-reminders-title">
          Mementouri pentru{' '}
          {day === addDaysIso(today, 1) ? 'mâine' : weekday.format(new Date(day + 'T12:00Z'))}
        </h2>
        {open ? (
          <strong>{count}</strong>
        ) : (
          <button type="button" aria-expanded={false} onClick={() => setBusy(true)}>
            <Icon name="check" /> {count}
          </button>
        )}
      </div>
      {open && (
        <>
          {rows.slice(0, all ? undefined : SHOWN).map(({ o, done: ready }) => {
            const text = reminderText(o.effectiveDate, o.startTime);
            const label = ' · ' + who(o.clientId) + ', ' + o.startTime;
            const prepared = () => {
              setBusy(true);
              markReminder(o, today);
            };
            return (
              <div className="day-row" key={o.appointmentId + o.originalDate}>
                <span>
                  <strong>{who(o.clientId)}</strong>{' '}
                  <small>
                    {o.startTime}
                    {ready
                      ? ' · memento pregătit'
                      : o.status === 'confirmata'
                        ? ' · confirmată'
                        : ''}
                  </small>
                </span>
                <button
                  type="button"
                  className="day-copy"
                  title="Copiază mementoul"
                  aria-label={'Copiază mementoul' + label}
                  onClick={() => {
                    navigator.clipboard.writeText(text).then(
                      () => {
                        if (!vault.isUnlocked()) return;
                        prepared();
                        toast('Mesaj copiat.', { tone: 'success' });
                      },
                      () => toast('Browserul nu permite copierea.', { tone: 'warning' }),
                    );
                  }}
                >
                  <Icon name="copy" />
                </button>
                <a
                  className="tf-btn tf-btn-secondary tf-btn-sm"
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  href={whatsAppLink(text)}
                  aria-label={(ready ? 'Din nou în WhatsApp' : 'Memento în WhatsApp') + label}
                  onClick={prepared}
                >
                  {ready ? 'Din nou' : 'WhatsApp'}
                </a>
              </div>
            );
          })}
          {!all && rows.length > SHOWN && (
            <Button size="sm" onPress={() => setAll(true)}>
              Arată toate ({rows.length})
            </Button>
          )}
          <p className="muted">În WhatsApp alegi destinatarul și confirmi trimiterea.</p>
        </>
      )}
    </section>
  );
}
