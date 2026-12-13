import { useState } from 'react';
import { t } from '../../text/ro';
import { Banner, Button, Sheet, toast } from '../../ui';
import { logout, refreshMe, useSession } from '../auth/auth-state';
import { useAction } from '../forms';
import { ChangePasswordSheet } from './ChangePasswordSheet';
import { ChangePinSheet } from './ChangePinSheet';
import { DeviceResetSheet } from './DeviceResetSheet';
import { Reconfigure2faSheet } from './Reconfigure2faSheet';
import { RegenerateBackupCodesSheet } from './RegenerateBackupCodesSheet';
import { RegenerateRecoveryCodeSheet } from './RegenerateRecoveryCodeSheet';

const options = [
  { label: t.settings.changePassword, Content: ChangePasswordSheet },
  { label: t.settings.changePin, Content: ChangePinSheet },
  { label: t.security.resetDevice, Content: DeviceResetSheet },
  { label: t.settings.resetTotp, Content: Reconfigure2faSheet },
  { label: t.security.backups, Content: RegenerateBackupCodesSheet },
  { label: t.security.rotate, Content: RegenerateRecoveryCodeSheet },
];
export function SecurityScreen() {
  const [selected, setSelected] = useState<(typeof options)[number]>();
  const me = useSession((s) => s.me);
  const action = useAction();
  function done() {
    setSelected(undefined);
    toast(t.access.ready, { tone: 'success' });
    if (selected?.Content === ChangePasswordSheet || selected?.Content === DeviceResetSheet)
      void action.run(refreshMe);
  }
  async function open(option: (typeof options)[number]) {
    if (!me && option.Content !== ChangePinSheet) await refreshMe();
    setSelected(option);
  }
  return (
    <section className="stack">
      <h2>{t.settings.securityTitle}</h2>
      <div className="settings-list">
        {options.map((option) => (
          <Button
            key={option.label}
            isDisabled={action.busy}
            onPress={() => void action.run(() => open(option))}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <p className="muted">{t.security.totalLoss}</p>
      {action.error && <Banner tone="danger">{action.error}</Banner>}
      <div className="actions">
        <Button variant="danger" isDisabled={action.busy} onPress={() => void action.run(logout)}>
          {t.settings.logout}
        </Button>
      </div>
      {selected && (
        <Sheet isOpen title={selected.label} onOpenChange={() => setSelected(undefined)}>
          <selected.Content onDone={done} />
        </Sheet>
      )}
    </section>
  );
}
