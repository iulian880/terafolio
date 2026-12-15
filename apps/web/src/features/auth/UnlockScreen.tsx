import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../text/ro';
import { PasswordField, Button } from '../../ui';
import { useSession, unlockPassword, advance, enter, refreshMe } from './auth-state';
import { hasPin, unlockWithPin } from '../../local/pin';
import { PinPad } from './PinPad';
import { useOnIdle } from '../../lock/use-on-idle';
import { Entry, Form, useAction, useCountdown, FormError } from '../forms';
export function UnlockScreen() {
  const { me, route } = useSession();
  const [password, setPassword] = useState(false);
  const showPassword = password || route.includes('parola');
  const [value, setValue] = useState('');
  const timer = useCountdown(),
    action = useAction();
  useOnIdle(() => {
    setValue('');
    action.setError('');
  });
  useEffect(() => {
    if (showPassword) return;
    let live = true;
    void hasPin(me?.userId).then((ok) => {
      if (live && !ok) setPassword(true);
    });
    return () => {
      live = false;
    };
  }, [showPassword, me?.userId]);
  async function unlock() {
    if (showPassword) {
      if (!navigator.onLine) throw new FormError(t.access.offlinePassword);
      await unlockPassword(await refreshMe(), value);
      await advance(true);
      return;
    }
    const result = await unlockWithPin(value, Date.now(), me?.userId);
    setValue('');
    if (result.status === 'wiped') {
      setPassword(true);
      throw new FormError(t.lock.pinLockedOut);
    }
    if (result.status === 'wrong')
      throw new FormError(t.access.attempts(result.attemptsLeftBeforeCooldown));
    if (result.status === 'cooldown') {
      timer.start(result.retryInMs);
      return;
    }
    await enter();
  }
  return (
    <Entry title={t.lock.title} hint={showPassword ? me?.email : t.lock.subtitle}>
      {showPassword ? (
        <Form action={action} submit={unlock} label={t.lock.unlockButton}>
          <PasswordField
            key="password"
            label={t.auth.passwordLabel}
            isRequired
            autoComplete="current-password"
            value={value}
            onChange={setValue}
          />
        </Form>
      ) : (
        <div className="lock-card">
          <Form
            action={action}
            submit={unlock}
            ownSubmit
            disabled={timer.seconds > 0 || value.length < 4}
          >
            <PinPad
              value={value}
              onChange={setValue}
              disabled={timer.seconds > 0}
              busy={action.busy}
              canSubmit={value.length >= 4}
            />
            {timer.seconds > 0 && <p role="status">{t.access.cooldown(timer.seconds)}</p>}
          </Form>
        </div>
      )}
      <div className="entry-links">
        {!showPassword && (
          <Button
            variant="ghost"
            onPress={() => {
              setValue('');
              setPassword(true);
              action.setError('');
            }}
          >
            {t.lock.usePassword}
          </Button>
        )}
        <Link to="/recuperare">{t.access.forgot}</Link>
        <Link to="/autentificare">{t.access.other}</Link>
      </div>
    </Entry>
  );
}
