import { useState } from 'react';
import { expandAppointmentOccurrences, type ExpandedOccurrence } from '@terafolio/shared';
import { downloadBlob } from '../../lib/download';
import { buildCalendarIcs } from '../../lib/ics-export';
import { markReminder } from '../../local/appointments';
import { selectAppointment, selectClient, useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtDate, t } from '../../text/ro';
import { Button, Icon, toast } from '../../ui';

// No phone number, dossier, names, notes or links. The user picks a recipient in WhatsApp.
export function reminderText(date: string, startTime: string) {
  return (
    'Bună ziua! Vă reamintesc de programarea din ' + fmtDate(date) + ', la ora ' + startTime + '.'
  );
}
export const whatsAppLink = (message: string) =>
  'https://wa.me/?text=' + encodeURIComponent(message);

export function AppointmentExtras({
  occurrence,
  stale,
}: {
  occurrence: ExpandedOccurrence;
  stale: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { effectiveDate, startTime, clientId, appointmentId, originalDate } = occurrence;
  const message = reminderText(effectiveDate, startTime);
  function current() {
    if (stale || !vault.isUnlocked()) return;
    const state = useEntities.getState();
    const appointment = selectAppointment(state, appointmentId);
    const client = selectClient(state, clientId);
    const saved =
      appointment &&
      expandAppointmentOccurrences(
        appointmentId,
        appointment.data,
        effectiveDate,
        effectiveDate,
      ).find(
        (o) =>
          o.originalDate === originalDate &&
          o.clientId === clientId &&
          o.startTime === startTime &&
          o.durationMin === occurrence.durationMin &&
          o.status === occurrence.status,
      );
    if (saved && client?.deletedHlc === null) return { saved, client };
    toast(t.calendar.toasts.changed, { tone: 'warning' });
  }
  function download() {
    const info = current();
    if (!info) return;
    const output = buildCalendarIcs([info.saved], new Map([[clientId, info.client]]));
    downloadBlob(
      new Blob([output], { type: 'text/calendar;charset=utf-8' }),
      'programare-' + effectiveDate + '.ics',
    );
    toast(t.calendar.exportIcsSuccess, { tone: 'success' });
  }
  return (
    <div className="tf-appt-extras">
      <button
        className="tf-extras-toggle"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon name="share" className="tf-icon-sm" /> Memento și calendar extern
        <Icon name="chevronRight" className="tf-icon-sm" />
      </button>
      {expanded &&
        (stale ? (
          <p>Salvează modificările și redeschide programarea.</p>
        ) : (
          <>
            <p className="tf-reminder-preview">{message}</p>
            <p>În WhatsApp alegi destinatarul și confirmi trimiterea.</p>
            <a
              className="tf-btn tf-btn-secondary tf-btn-md"
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              href={whatsAppLink(message)}
              onClick={(event) => {
                if (current()) markReminder(occurrence, todayIsoDate());
                else event.preventDefault();
              }}
            >
              Deschide WhatsApp <Icon name="externalLink" className="tf-icon-sm" />
            </a>
            <p>
              Fișierul pentru calendar include ora și numărul dosarului, fără nume sau notițe.
              Modificările ulterioare nu se sincronizează.
            </p>
            <Button type="button" onPress={download}>
              <Icon name="calendar" className="tf-icon-sm" />
              Descarcă programarea (.ics)
            </Button>
          </>
        ))}
    </div>
  );
}
