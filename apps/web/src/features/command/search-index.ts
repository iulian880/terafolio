import { addDaysIso, formatClientLabel, formatProtocolNumber, sessionPreview } from '@dc/shared';
import type { AppointmentRecord, ClientRecord, SessionRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { collectOccurrencesInRange, formatAppointmentClient } from '../calendar/calendar-utils';
import { normalizeSearch } from '../library/library-utils';

const APPOINTMENT_WINDOW_DAYS = 60;
const DEFAULT_APPOINTMENT_LIMIT = 30;

const BUCHAREST_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatIsoToRoDate(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

interface Context {
  clients: readonly ClientRecord[];
  sessions: readonly SessionRecord[];
  appointments?: readonly AppointmentRecord[];
  todayIso?: string;
  activeClientId?: string | undefined;
  activeSessionId?: string | undefined;
  focusMode?: boolean;
}
type Action = keyof typeof t.command.actions;
export type CommandItem = { label: string; detail?: string } & (
  | { group: 'actions'; action: Action }
  | { group: 'dossiers' | 'protocols'; id: string }
  | { group: 'appointments'; appointmentId: string; date: string }
);

/** Scope this index to the open palette. Never keep its decrypted previews across a lock. */
export function createCommandIndex(ctx: Context) {
  const actions: Action[] = ['newClient'];
  if (ctx.activeClientId) actions.push('newSession');
  actions.push('newAppointment');
  if (ctx.activeSessionId) actions.push(ctx.focusMode ? 'focusExit' : 'focusEnter');
  actions.push('lockNow', 'today', 'library', 'calendar', 'reports', 'financial', 'settings');
  const items: CommandItem[] = actions.map((action) => ({
    group: 'actions',
    action,
    label: t.command.actions[action],
  }));
  for (const { id, data } of ctx.clients) {
    items.push({
      group: 'dossiers',
      id,
      label: [formatClientLabel(data.number, data.code), data.displayName?.trim()]
        .filter(Boolean)
        .join(' · '),
      detail: data.reason,
    });
  }
  for (const { id, data } of ctx.sessions) {
    items.push({
      group: 'protocols',
      id,
      label: t.dossier.sessions.protocolLabel(formatProtocolNumber(data.protocolNo)),
      detail: [data.clientLabel, sessionPreview(data)].filter(Boolean).join(' · '),
    });
  }

  const appointments = ctx.appointments ?? [];
  const appointmentItems: Extract<CommandItem, { group: 'appointments' }>[] = [];
  if (appointments.length > 0) {
    const today = ctx.todayIso ?? BUCHAREST_DATE_FORMAT.format(new Date());
    const rangeEnd = addDaysIso(today, APPOINTMENT_WINDOW_DAYS);
    const clientsById = new Map<string, ClientRecord>();
    for (const client of ctx.clients) {
      if (client.deletedHlc === null) {
        clientsById.set(client.id, client);
      }
    }
    const occurrences = collectOccurrencesInRange(appointments, clientsById, today, rangeEnd);
    for (const occ of occurrences) {
      if (occ.status === 'anulata') continue;
      const client = clientsById.get(occ.clientId);
      if (!client) continue;
      const clientLabel = formatAppointmentClient(client);
      const detail = [
        t.calendar.status[occ.status],
        occ.isRecurring ? t.calendar.recurringBadge : '',
      ]
        .filter(Boolean)
        .join(' · ');
      appointmentItems.push({
        group: 'appointments',
        appointmentId: occ.appointmentId,
        date: occ.effectiveDate,
        label: `${formatIsoToRoDate(occ.effectiveDate)} · ${occ.startTime} · ${clientLabel}`,
        detail,
      });
    }
  }

  const allItems = items.concat(appointmentItems);
  const initial = allItems.slice(0, items.length + DEFAULT_APPOINTMENT_LIMIT);
  const text = allItems.map((item) =>
    normalizeSearch(
      item.group === 'appointments'
        ? `${item.label} ${item.date} ${item.detail ?? ''}`
        : `${item.label} ${item.detail ?? ''}`,
    ),
  );
  return (query: string) => {
    const needle = normalizeSearch(query);
    if (!needle) return initial;
    return allItems.filter((_, i) => text[i]?.includes(needle));
  };
}

export function searchCommandItems(query: string, ctx: Context): CommandItem[] {
  return createCommandIndex(ctx)(query);
}
