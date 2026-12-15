import { Link } from 'react-router';
import { useEffect, useState, type ComponentType } from 'react';
import { hasPin } from '../../local/pin';
import { t } from '../../text/ro';
import { Banner, Button, Icon, Sheet, toast } from '../../ui';
import { logout, refreshMe, useSession } from '../auth/auth-state';
import { useAction } from '../forms';
import { AuditLogPanel } from './AuditLogPanel';
import { ChangePasswordSheet } from './ChangePasswordSheet';
import { ChangePinSheet } from './ChangePinSheet';
import { DeviceResetSheet } from './DeviceResetSheet';
import { Reconfigure2faSheet } from './Reconfigure2faSheet';
import { RegenerateBackupCodesSheet } from './RegenerateBackupCodesSheet';
import { RegenerateRecoveryCodeSheet } from './RegenerateRecoveryCodeSheet';
import { SessionsPanel } from './SessionsPanel';

type SheetContentProps = {
  onDone: () => void;
  onLockChange?: (locked: boolean) => void;
};
type Option = {
  label: string;
  hint: string;
  Content: ComponentType<SheetContentProps>;
};
const h = t.settings.hints;
const options: Option[] = [
  { label: t.settings.changePassword, hint: h.changePassword, Content: ChangePasswordSheet },
  { label: t.settings.changePin, hint: h.changePin, Content: ChangePinSheet },
  { label: t.security.resetDevice, hint: h.resetDevice, Content: DeviceResetSheet },
  { label: t.settings.resetTotp, hint: h.resetTotp, Content: Reconfigure2faSheet },
  { label: t.security.backups, hint: h.backups, Content: RegenerateBackupCodesSheet },
  { label: t.security.rotate, hint: h.rotate, Content: RegenerateRecoveryCodeSheet },
];

function Row({
  option,
  state,
  disabled,
  onOpen,
}: {
  option: Option;
  state?: string;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className="ledger-row" disabled={disabled} onClick={onOpen}>
        <span className="ledger-text">
          <strong>{option.label}</strong>
          <small>{option.hint}</small>
        </span>
        {state && <span className="ledger-state">{state}</span>}
        <Icon name="chevronRight" className="dc-icon-sm" />
      </button>
    </li>
  );
}

export function SecurityScreen() {
  const [selected, setSelected] = useState<Option>();
  const [sheetLocked, setSheetLocked] = useState(false);
  const [pin, setPin] = useState<boolean>();
  const me = useSession((s) => s.me);
  const action = useAction();
  useEffect(() => {
    let live = true;
    void hasPin().then((value) => live && setPin(value));
    return () => {
      live = false;
    };
  }, [selected]);
  function done() {
    setSheetLocked(false);
    setSelected(undefined);
    toast(t.access.ready, { tone: 'success' });
    if (selected?.Content === ChangePasswordSheet || selected?.Content === DeviceResetSheet)
      void action.run(refreshMe);
  }
  async function open(option: Option) {
    if (!me && option.Content !== ChangePinSheet) await refreshMe();
    setSheetLocked(false);
    setSelected(option);
  }
  const state = (option: Option) => {
    if (option.Content === ChangePinSheet && pin !== undefined)
      return pin ? t.settings.pinSet : t.settings.pinUnset;
    if (option.Content === Reconfigure2faSheet && me)
      return me.pendingTotpReset
        ? t.settings.resetScheduled
        : me.totpEnabled
          ? t.settings.active
          : t.settings.inactive;
    return undefined;
  };
  return (
    <section className="stack">
      <ul className="ledger">
        {options.map((option) => (
          <Row
            key={option.label}
            option={option}
            state={state(option)}
            disabled={action.busy}
            onOpen={() => void action.run(() => open(option))}
          />
        ))}
      </ul>
      <p className="muted">{t.security.totalLoss}</p>
      <p className="muted dc-server-link">
        <Link to="/setari/server">{t.serverView.title}</Link>
      </p>
      <SessionsPanel />
      <AuditLogPanel />
      {action.error && <Banner tone="danger">{action.error}</Banner>}
      <div className="actions ledger-exit">
        <Button variant="danger" isDisabled={action.busy} onPress={() => void action.run(logout)}>
          {t.settings.logout}
        </Button>
      </div>
      {selected && (
        <Sheet
          isOpen
          title={selected.label}
          isDismissable={!sheetLocked}
          onOpenChange={(isOpen) => {
            if (!isOpen && !sheetLocked) setSelected(undefined);
          }}
        >
          <selected.Content onDone={done} onLockChange={setSheetLocked} />
        </Sheet>
      )}
    </section>
  );
}
