import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { localDb } from '../../local/db';
import { vault } from '../../local/vault';
import { configurePasskey } from '../../local/passkey';
import { Icon, PasswordField, Sheet, toast } from '../../ui';
import { Form, FormError, useAction, useCountdown } from '../forms';
import { useOnIdle } from '../../lock/use-on-idle';
import { useSession } from './auth-state';
import { t } from '../../text/ro';
export function DeviceUnlockSettings() {
  const [enabled, setEnabled] = useState<boolean>();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const action = useAction();
  const timer = useCountdown();
  const owner = useSession((state) => state.me?.userId);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const cancel = () => request.current?.abort();
    const off = vault.onLock(cancel);
    return () => {
      off();
      cancel();
    };
  }, [owner]);
  useOnIdle(() => {
    request.current?.abort();
    setPin('');
  });
  useEffect(() => {
    let live = true;
    const id = vault.userId;
    if (id && typeof PublicKeyCredential !== 'undefined') {
      void localDb.device
        .get('pin')
        .then(async (row) => {
          if (row?.userId !== id) return;
          const available =
            row.passkey ||
            (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
          if (live && available && vault.userId === id && vault.isUnlocked())
            setEnabled(!!row.passkey);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, []);
  if (enabled === undefined) return null;
  const label = enabled ? 'Dezactivează cheia de acces' : 'Activează cheia de acces';
  async function save() {
    const { epoch, userId } = vault;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const isCurrent = () => {
      const { me, signingOut } = useSession.getState();
      return (
        !signingOut &&
        me?.userId === owner &&
        (!me || (me.stage === 'full' && me.userId === userId)) &&
        vault.epoch === epoch &&
        vault.isUnlocked() &&
        vault.userId === userId
      );
    };
    const value = pin;
    setPin('');
    let result;
    try {
      result = await configurePasskey(value, !enabled, { signal, isCurrent });
    } catch {
      if (signal.aborted || !isCurrent()) return;
      throw new FormError(
        'Dispozitivul nu acceptă această opțiune sau confirmarea a fost anulată.',
      );
    } finally {
      if (request.current === controller) request.current = null;
    }
    if (signal.aborted || !isCurrent()) return;
    if (result.status === 'wiped') {
      setOpen(false);
      setEnabled(undefined);
      toast(t.lock.pinLockedOut, { tone: 'warning' });
      return;
    }
    if (result.status === 'wrong')
      throw new FormError(t.access.attempts(result.attemptsLeftBeforeCooldown));
    if (result.status === 'cooldown') {
      timer.start(result.retryInMs);
      return;
    }
    setEnabled(!enabled);
    setOpen(false);
    toast(
      enabled ? 'Cheia a fost dezactivată pe acest dispozitiv.' : 'Cheia de acces este activă.',
      { tone: 'success' },
    );
  }
  return (
    <li>
      <button
        type="button"
        className="ledger-row"
        aria-label={label}
        onClick={() => {
          action.setError('');
          setOpen(true);
        }}
      >
        <span className="ledger-text">
          <strong>{label}</strong>
          <small>Face ID, amprentă sau codul dispozitivului.</small>
        </span>
        <span className="ledger-state">{enabled ? t.settings.active : t.settings.inactive}</span>
        <Icon name="chevronRight" className="tf-icon-sm" />
      </button>
      <Sheet
        isOpen={open}
        title={label}
        isDismissable={!action.busy}
        onOpenChange={(v) => {
          if (!action.busy) {
            setOpen(v);
            setPin('');
          }
        }}
      >
        <p>
          Poți deschide seiful cu Face ID, amprenta sau codul dispozitivului, după autentificare.
          PIN-ul rămâne disponibil. Schimbarea sau eliminarea PIN-ului dezactivează cheia aici.
        </p>
        <p>
          {enabled
            ? 'Poți șterge separat cheia salvată în managerul de parole.'
            : 'Confirmă PIN-ul. Dispozitivul îți va cere să creezi cheia și să o verifici.'}
        </p>
        <Form
          action={action}
          submit={save}
          label={label}
          disabled={timer.seconds > 0 || !/^\d{4,12}$/.test(pin)}
        >
          <PasswordField
            label={t.security.currentPin}
            isRequired
            value={pin}
            onChange={setPin}
            autoComplete="off"
            inputMode="numeric"
            isDisabled={action.busy || timer.seconds > 0}
            maxLength={12}
            pattern="[0-9]{4,12}"
          />
          {timer.seconds > 0 && <p role="status">{t.access.cooldown(timer.seconds)}</p>}
        </Form>
      </Sheet>
    </li>
  );
}
