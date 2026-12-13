import { formatClientLabel, formatProtocolNumber, sessionPreview } from '@dc/shared';
import type { ClientRecord, SessionRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { normalizeSearch } from '../library/library-utils';

interface Context {
  clients: readonly ClientRecord[];
  sessions: readonly SessionRecord[];
  activeClientId?: string | undefined;
  activeSessionId?: string | undefined;
  focusMode?: boolean;
}
type Action = keyof typeof t.command.actions;
export type CommandItem = { label: string; detail?: string } & (
  { group: 'actions'; action: Action } | { group: 'dossiers' | 'protocols'; id: string }
);

export function searchCommandItems(query: string, ctx: Context): CommandItem[] {
  const actions: Action[] = ['newClient'];
  if (ctx.activeClientId) actions.push('newSession');
  if (ctx.activeSessionId) actions.push(ctx.focusMode ? 'focusExit' : 'focusEnter');
  actions.push('lockNow', 'library', 'settings');
  const items: CommandItem[] = actions.map((action) => ({
    group: 'actions',
    action,
    label: t.command.actions[action],
  }));
  for (const { id, data } of ctx.clients) {
    items.push({
      group: 'dossiers',
      id,
      label: formatClientLabel(data.number, data.code),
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
  const needle = normalizeSearch(query);
  return needle
    ? items.filter((item) =>
        normalizeSearch(item.label + ' ' + (item.detail ?? '')).includes(needle),
      )
    : items;
}
