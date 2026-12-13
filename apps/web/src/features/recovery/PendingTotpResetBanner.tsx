import { submit } from '../../api/client';
import { fmtDateTime, t } from '../../text/ro';
import { Banner, Button } from '../../ui';
import { refreshMe, useSession } from '../auth/auth-state';
import { useAction } from '../forms';

export function PendingTotpResetBanner() {
  const pending = useSession((s) => s.me?.pendingTotpReset);
  const action = useAction();
  if (!pending) return null;
  async function cancel() {
    await submit('/auth/2fa/lost/cancel');
    await refreshMe();
  }
  return (
    <Banner
      tone="warning"
      action={
        <Button loading={action.busy} onPress={() => void action.run(cancel)}>
          {t.security.cancelReset}
        </Button>
      }
    >
      {t.security.pending(fmtDateTime(pending.effectiveAt))}
      {action.error && <p role="alert">{action.error}</p>}
    </Banner>
  );
}
