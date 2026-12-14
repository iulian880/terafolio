import { useState } from 'react';
import { useSyncStatus } from '../sync/status';
import { useSaveStatus } from '../local/save-queue';
import { useSession } from '../features/auth/auth-state';
import { t } from '../text/ro';
import { Button, Sheet } from '../ui';
export function SyncIndicator({ mobile = false }: { mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const { state, pending, oversized } = useSyncStatus();
  const saving = useSaveStatus((s) => s.pending);
  const label = oversized
    ? t.sync.oversized
    : state === 'offline'
      ? t.preferences.offline(pending)
      : state === 'error'
        ? t.preferences.error
        : saving
          ? t.common.saving
          : state === 'syncing' || pending
            ? t.sync.syncing
            : t.sync.synced;
  const retry = () => void useSession.getState().engine?.syncNow();
  return (
    <>
      <button
        type="button"
        className="sync-state"
        data-state={oversized ? 'error' : state}
        aria-label={label}
        title={label}
        onClick={() => {
          if (mobile || oversized) setOpen(true);
          else retry();
        }}
      >
        <span aria-hidden="true" />
        <span className={mobile ? 'sr-only' : 'sync-text'} aria-live="polite">
          {label}
        </span>
      </button>
      <Sheet isOpen={open} onOpenChange={setOpen} title={t.preferences.sync}>
        <p role="status">{label}</p>
        {oversized && <p>{t.sync.oversizedHelp}</p>}
        {state === 'offline' && <p>{t.sync.bannerOfflineDescription}</p>}
        <Button onPress={retry}>{t.common.retry}</Button>
      </Sheet>
    </>
  );
}
