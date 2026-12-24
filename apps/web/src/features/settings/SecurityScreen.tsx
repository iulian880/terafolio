import { Link } from 'react-router';
import { useEffect, useState, type ComponentType } from 'react';
import { AUTO_LOCK_MINUTES, PROFILE_ID } from '@terafolio/shared';
import { selectProfile, useEntities } from '../../local/entities';
import { hasPin } from '../../local/pin';
import { t } from '../../text/ro';
import { Banner, Button, Icon, Sheet, toast } from '../../ui';
import { logout, refreshMe, useSession } from '../auth/auth-state';
import { useAction } from '../forms';
import { DeviceUnlockSettings } from '../auth/DeviceUnlockSettings';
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
        <Icon name="chevronRight" className="tf-icon-sm" />
      </button>
    </li>
  );
}

export function SecurityScreen() {
  const [selected, setSelected] = useState<Option>();
  const [sheetLocked, setSheetLocked] = useState(false);
  const [pin, setPin] = useState<boolean>();
  const me = useSession((s) => s.me);
  const autoLock = useEntities((state) => selectProfile(state).autoLockMin);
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
    if (
      selected?.Content === ChangePasswordSheet ||
      selected?.Content === DeviceResetSheet ||
      selected?.Content === Reconfigure2faSheet
    )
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
    if (option.Content === RegenerateRecoveryCodeSheet && me)
      return me.recoverySet ? t.settings.configured : t.settings.missing;
    return undefined;
  };
  const rows = (more: boolean) =>
    options
      .filter(
        ({ Content }) =>
          (Content === DeviceResetSheet ||
            Content === RegenerateRecoveryCodeSheet ||
            Content === RegenerateBackupCodesSheet) === more &&
          (Content !== RegenerateBackupCodesSheet || me?.totpEnabled),
      )
      .map((option) =>
        option.Content === Reconfigure2faSheet && me?.totpEnabled === false
          ? {
              ...option,
              label: 'Activează autentificarea în doi pași',
              hint: 'Protejează contul cu o aplicație de autentificare.',
            }
          : option.Content === ChangePinSheet && pin === false
            ? { ...option, label: 'Activează PIN-ul', hint: 'Deblochează seiful și fără internet.' }
            : option,
      )
      .map((option) => (
        <Row
          key={option.label}
          option={option}
          state={state(option)}
          disabled={action.busy || (option.Content === ChangePinSheet && pin === undefined)}
          onOpen={() => void action.run(() => open(option))}
        />
      ));
  return (
    <section className="stack">
      <ul className="ledger">
        {rows(false)}
        <DeviceUnlockSettings />
      </ul>
      {action.error && <Banner tone="danger">{action.error}</Banner>}
      <fieldset className="auto-lock">
        <legend>{t.settings.autoLockLabel}</legend>
        <div className="segments" data-glide="lock">
          {AUTO_LOCK_MINUTES.map((minutes) => (
            <label key={minutes}>
              <input
                type="radio"
                name="lock"
                aria-label={t.settings.autoLockMinutes(minutes)}
                checked={autoLock === minutes}
                onChange={() =>
                  useEntities.getState().put('profile', PROFILE_ID, { autoLockMin: minutes })
                }
              />
              {t.settings.autoLockShort(minutes)}
            </label>
          ))}
        </div>
      </fieldset>
      <SessionsPanel />
      <details className="disclosure">
        <summary>
          <Icon name="key" />
          Recuperare și coduri de rezervă
          <Icon name="chevronRight" />
        </summary>
        <div>
          <ul className="ledger">{rows(true)}</ul>
          <p className="muted">{t.security.totalLoss}</p>
        </div>
      </details>
      <details className="disclosure">
        <summary>
          <Icon name="history" />
          Jurnal de securitate
          <Icon name="chevronRight" />
        </summary>
        <div>
          <AuditLogPanel />
        </div>
      </details>
      <nav className="rows security-more" aria-label="Contul tău">
        <Link to="/setari/server">
          <Icon name="eye" />
          {t.serverView.title}
          <Icon name="chevronRight" />
        </Link>
        <Link to="/setari/cont" data-tone="danger">
          <Icon name="trash" />
          {t.settings.accountRow}
          <Icon name="chevronRight" />
        </Link>
      </nav>
      <div className="actions">
        <Button isDisabled={action.busy} onPress={() => void action.run(logout)}>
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
          {selected.Content === ChangePinSheet ? (
            <ChangePinSheet onDone={done} initial={pin === false} />
          ) : (
            <selected.Content onDone={done} onLockChange={setSheetLocked} />
          )}
        </Sheet>
      )}
    </section>
  );
}
