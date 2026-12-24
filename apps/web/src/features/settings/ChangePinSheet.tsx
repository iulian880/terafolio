import { useState } from 'react';
import { b64u, UnlockResponse } from '@terafolio/shared';
import { api } from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { skipPin } from '../../local/shortcut';
import { setPin, unlockWithPin } from '../../local/pin';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, PasswordField } from '../../ui';
import { refreshMe } from '../auth/auth-state';
import { Form, FormError, NewPin, useAction, useCountdown } from '../forms';

async function verifyPassword(password: string) {
  const me = await refreshMe();
  const { authKey } = await passwordKeys(password, b64u.decode(me.kdfSalt), me.kdfParams);
  try {
    const result = await api.post(
      '/auth/unlock',
      { authKey: b64u.encode(authKey) },
      UnlockResponse,
      { 'X-Terafolio-User': me.userId },
    );
    if (result.userId !== me.userId) throw new FormError(t.errors.unauthorized);
  } finally {
    authKey.fill(0);
  }
}

export function ChangePinSheet({
  onDone,
  initial = false,
}: {
  onDone: () => void;
  initial?: boolean;
}) {
  const [current, setCurrent] = useState('');
  const [pin, setNewPin] = useState('');
  const [password, setPassword] = useState(initial);
  const [remove, setRemove] = useState(false);
  const action = useAction(),
    timer = useCountdown();
  function switchMode() {
    setCurrent('');
    setPassword(!password);
    action.setError('');
  }
  async function save() {
    const userId = vault.userId;
    const epoch = vault.epoch;
    if (!userId) throw new FormError(t.errors.unauthorized);
    if (password) await verifyPassword(current);
    else {
      const result = await unlockWithPin(current, Date.now(), userId, true);
      if (result.status === 'wiped') {
        switchMode();
        throw new FormError(t.lock.pinLockedOut);
      }
      if (result.status === 'wrong')
        throw new FormError(t.access.attempts(result.attemptsLeftBeforeCooldown));
      if (result.status === 'cooldown') {
        timer.start(result.retryInMs);
        return;
      }
    }
    if (vault.epoch !== epoch || vault.userId !== userId)
      throw new FormError(t.errors.unauthorized);
    if (remove) await skipPin();
    else await setPin(pin);
    onDone();
  }
  return (
    <Form
      action={action}
      submit={save}
      label={remove ? 'Dezactivează PIN-ul' : t.common.save}
      disabled={!password && timer.seconds > 0}
    >
      <PasswordField
        key={String(password)}
        label={password ? t.security.currentPassword : t.security.currentPin}
        isRequired
        autoComplete={password ? 'current-password' : 'off'}
        inputMode={password ? 'text' : 'numeric'}
        maxLength={password ? undefined : 12}
        pattern={password ? undefined : '[0-9]{4,12}'}
        value={current}
        onChange={setCurrent}
      />
      {!password && timer.seconds > 0 && <p role="status">{t.access.cooldown(timer.seconds)}</p>}
      {!initial && (
        <Button variant="ghost" isDisabled={action.busy} onPress={switchMode}>
          {password ? t.access.pinMode : t.security.passwordMode}
        </Button>
      )}
      {!initial && (
        <label className="check">
          <input
            type="checkbox"
            checked={remove}
            onChange={(e) => {
              setRemove(e.target.checked);
              setNewPin('');
            }}
          />
          Renunță la PIN pe acest dispozitiv
        </label>
      )}
      {remove ? (
        <p>
          Fără PIN, oricine folosește acest browser poate deschide seiful cât timp sesiunea este
          activă. Cu „Mereu”, seiful se deschide automat. Ai nevoie de internet.
        </p>
      ) : (
        <>
          <p className="muted">{t.security.newPin}</p>
          <NewPin value={pin} onChange={setNewPin} />
        </>
      )}
    </Form>
  );
}
