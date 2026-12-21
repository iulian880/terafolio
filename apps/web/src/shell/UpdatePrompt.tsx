import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useSaveStatus, saveQueue } from '../local/save-queue';
import { useSyncStatus } from '../sync/status';
import { Button, toast } from '../ui';
import { t } from '../text/ro';
import { listenForInstall, maskBackground } from './device';
import './update.css';

function readyToReload() {
  const local = useSaveStatus.getState();
  const sync = useSyncStatus.getState();
  return (
    !document.hidden &&
    navigator.onLine &&
    !document.querySelector('[aria-modal="true"]') &&
    local.state === 'ok' &&
    !local.pending &&
    sync.state === 'idle' &&
    !sync.pending &&
    !sync.oversized
  );
}

export function UpdatePrompt() {
  useEffect(maskBackground, []);
  useEffect(listenForInstall, []);
  const requested = useRef(false);
  const [activated, setActivated] = useState(false);
  const handled = useRef<ServiceWorker | null>(null);
  function onNeedReload() {
    const worker = navigator.serviceWorker?.controller;
    if (worker && worker === handled.current) return;
    handled.current = worker ?? null;
    // Another tab can activate the worker. Never reload this tab on its behalf.
    if (requested.current && readyToReload()) window.location.reload();
    else {
      requested.current = false;
      setActivated(true);
    }
  }
  const {
    needRefresh: [refresh, setRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onNeedReload });
  useEffect(() => {
    // Workbox can classify a controller change in the initial installation
    // tab as a first install, even after it prompted for a later version.
    const sw = navigator.serviceWorker;
    if (!refresh || !sw) return;
    sw.addEventListener('controllerchange', onNeedReload);
    return () => sw.removeEventListener('controllerchange', onNeedReload);
  }, [refresh]);
  const { state, pending } = useSaveStatus();
  const sync = useSyncStatus();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  if (
    (!refresh && !activated) ||
    pending ||
    state === 'error' ||
    sync.pending ||
    sync.state !== 'idle' ||
    sync.oversized
  )
    return null;
  async function apply() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await saveQueue.flush();
      if (!readyToReload()) {
        toast('Încheie editarea și verifică sincronizarea înainte de actualizare.');
        return;
      }
      if (activated) window.location.reload();
      else {
        requested.current = true;
        await updateServiceWorker(true);
      }
    } catch {
      requested.current = false;
      toast(t.access.updateFailed, { tone: 'danger' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="dc-toast-region">
      <div role="status" className="dc-toast update-prompt">
        {t.access.refresh}
        <Button isDisabled={busy} onPress={() => void apply()}>
          {t.access.update}
        </Button>
        <Button
          isDisabled={busy}
          onPress={() => {
            requested.current = false;
            setRefresh(false);
            setActivated(false);
          }}
        >
          {t.common.close}
        </Button>
      </div>
    </div>
  );
}
