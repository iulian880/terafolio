import type { ClientData } from '@terafolio/shared';
import type { SessionRecord } from '../local/entities';

export const SUPERVISION_COUNTS = [3, 5, 10, 'all'] as const;
export type SupervisionCount = (typeof SUPERVISION_COUNTS)[number];
export const DEFAULT_SUPERVISION_COUNT: SupervisionCount = 5;

const newestFirst = (a: SessionRecord, b: SessionRecord) =>
  b.data.date.localeCompare(a.data.date) ||
  b.data.sessionNo - a.data.sessionNo ||
  b.id.localeCompare(a.id);

/**
 * The last N finalized protocols, sessions marked for supervision first, returned in
 * chronological order for reading.
 */
export function pickSupervisionSessions(
  sessions: readonly SessionRecord[],
  count: SupervisionCount,
): SessionRecord[] {
  const finalized = sessions.filter((s) => s.data.status === 'finalizata');
  const marked = finalized.filter((s) => s.data.supervision).sort(newestFirst);
  const rest = finalized.filter((s) => !s.data.supervision).sort(newestFirst);
  const ranked = [...marked, ...rest];
  const picked = count === 'all' ? ranked : ranked.slice(0, count);
  return picked.sort((a, b) => -newestFirst(a, b));
}

export type SupervisionBlock = 'client_provisional' | 'protocol_provisional' | 'no_sessions';

export function supervisionExportBlock(
  client: Pick<ClientData, 'numberProvisional'>,
  picked: readonly SessionRecord[],
): SupervisionBlock | null {
  if (client.numberProvisional) return 'client_provisional';
  if (picked.some((s) => s.data.protocolProvisional)) return 'protocol_provisional';
  if (picked.length === 0) return 'no_sessions';
  return null;
}

export function supervisionPdfFilename(number: number, code: string): string {
  const safe =
    code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || 'CLIENT';
  return `Rezumat-supervizare-${String(number).padStart(3, '0')}-${safe}.pdf`;
}
