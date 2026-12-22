import { useSaveStatus } from '../../local/save-queue';
import { useSyncStatus } from '../../sync/status';
import { t } from '../../text/ro';

const s = t.settings;

/** Whether edits are safe: saved locally, and how far the encrypted sync got. */
export function SaveBadge({ quiet = false }: { quiet?: boolean }) {
  const { state, pending } = useSyncStatus();
  const save = useSaveStatus();
  const [label, tone] =
    save.state === 'error'
      ? [s.badge.saveError, 'danger']
      : save.pending
        ? [s.badge.saving, 'pending']
        : state === 'offline'
          ? [s.badge.offline(pending), 'pending']
          : state === 'error'
            ? [s.badge.syncError, 'danger']
            : state === 'syncing' || pending
              ? [s.badge.syncing, 'pending']
              : [s.badge.synced, 'ok'];
  // Saving is expected to work. Only an exception is worth a line that moves the page.
  if (quiet && tone !== 'danger' && state !== 'offline') return null;
  return (
    <span className="save-badge" data-tone={tone}>
      {label}
    </span>
  );
}
