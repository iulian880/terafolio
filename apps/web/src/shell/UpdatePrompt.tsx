import { useRegisterSW } from 'virtual:pwa-register/react';
import { useSaveStatus, saveQueue } from '../local/save-queue';
import { Button } from '../ui';
import { t } from '../text/ro';
export function UpdatePrompt() {
  const {
    needRefresh: [refresh, setRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  const { state, pending } = useSaveStatus();
  if (!refresh || pending || state === 'error') return null;
  async function apply() {
    await saveQueue.flush();
    if (useSaveStatus.getState().state === 'ok' && !useSaveStatus.getState().pending)
      await updateServiceWorker(true);
  }
  return (
    <div className="dc-toast-region">
      <div role="status" className="dc-toast">
        {t.access.refresh}
        <Button onPress={() => void apply()}>{t.access.update}</Button>
        <Button onPress={() => setRefresh(false)}>{t.common.close}</Button>
      </div>
    </div>
  );
}
