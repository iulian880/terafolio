import { useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useSaveStatus, saveQueue } from '../local/save-queue';
import { Button, toast } from '../ui';
import { t } from '../text/ro';
export function UpdatePrompt() {
  const {
    needRefresh: [refresh, setRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  const { state, pending } = useSaveStatus();
  // A ref, not only state: two presses in the same tick must not start two updates.
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!refresh || pending || state === 'error') return null;
  async function apply() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await saveQueue.flush();
      if (useSaveStatus.getState().state === 'ok' && !useSaveStatus.getState().pending)
        await updateServiceWorker(true);
    } catch {
      toast(t.access.updateFailed, { tone: 'danger' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="dc-toast-region">
      <div role="status" className="dc-toast">
        {t.access.refresh}
        <Button isDisabled={busy} onPress={() => void apply()}>
          {t.access.update}
        </Button>
        <Button onPress={() => setRefresh(false)}>{t.common.close}</Button>
      </div>
    </div>
  );
}
