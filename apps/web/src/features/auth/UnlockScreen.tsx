import { useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../text/ro';
import { PasswordField, Button } from '../../ui';
import { useSession, unlockPassword, advance, enter, refreshMe } from './auth-state';
import { unlockWithPin, clearPin } from '../../local/pin';
import { Entry, Form, useAction, useCountdown, FormError } from '../forms';
export function UnlockScreen() {
  const { me, route } = useSession();
  const [password, setPassword] = useState(route.includes('parola'));
  const [value, setValue] = useState('');
  const timer = useCountdown(),
    action = useAction();
  async function unlock() {
    if (password) {
      if (!navigator.onLine) throw new FormError(t.access.offlinePassword);
      await unlockPassword(await refreshMe(), value);
      await clearPin();
      await advance();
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
    <Entry title={t.lock.title} hint={password ? me?.email : t.lock.subtitle}>
      <Form
        action={action}
        submit={unlock}
        label={t.lock.unlockButton}
        disabled={!password && (timer.seconds > 0 || value.length < 4)}
      >
        <PasswordField
          key={String(password)}
          label={password ? t.auth.passwordLabel : t.lock.pinLabel}
          isRequired
          inputMode={password ? 'text' : 'numeric'}
          maxLength={password ? undefined : 12}
          autoComplete={password ? 'current-password' : 'off'}
          value={value}
          onChange={(v) => setValue(password ? v : v.replace(/\D/g, ''))}
        />
        {!password && timer.seconds > 0 && <p role="status">{t.access.cooldown(timer.seconds)}</p>}
      </Form>
      <div className="entry-links">
        {!password && (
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
