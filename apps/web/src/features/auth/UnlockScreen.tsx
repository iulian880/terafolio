import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../text/ro';
import { PasswordField, Button, Spinner } from '../../ui';
import { pulse } from '../../ui/haptics';
import { useSession, unlockPassword, advance, enter, refreshMe, boot } from './auth-state';
import { hasPin, unlockWithPin } from '../../local/pin';
import { localDb } from '../../local/db';
import { unlockDevice } from '../../local/shortcut';
import { ApiError } from '../../api/client';
import { PinPad } from './PinPad';
import { useOnIdle } from '../../lock/use-on-idle';
import { Entry, Form, useAction, useCountdown, FormError } from '../forms';
export function UnlockScreen() {
  const { me, route } = useSession();
  const [password, setPassword] = useState(false);
  const [mode, setMode] = useState<'pin' | 'device'>();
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
    void Promise.all([hasPin(me?.userId), me?.stage === 'full' && localDb.shortcut.get(me.userId)])
      .then(([pin, device]) => {
        if (!live) return;
        if (pin) setMode('pin');
        else if (device) setMode('device');
        else setPassword(true);
      })
      .catch(() => {
        if (live) setPassword(true);
      });
    return () => {
      live = false;
    };
  }, [showPassword, me?.userId, me?.stage]);
  async function unlock() {
    if (!showPassword && mode === 'device' && me) {
      if (!navigator.onLine)
        throw new FormError('Conectează-te la internet pentru a deschide seiful.');
      try {
        if (!(await unlockDevice(me.userId))) {
          setPassword(true);
          return;
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          await boot();
          return;
        }
        throw e;
      }
      pulse();
      await enter();
      return;
    }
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
  if (!showPassword && !mode)
    return (
      <main className="dc-auth-page">
        <Spinner label={t.app.loading} />
      </main>
    );
  if (!showPassword && mode === 'device') {
    return (
      <main className="dc-auth-page dc-open-vault">
        <section>
          <img src="/icons/icon.svg" width="56" height="56" alt={t.app.name} />
          <h1>{t.lock.title}</h1>
          <Form action={action} submit={unlock} label="Deschide seiful" />
        </section>
      </main>
    );
  }
  return (
    <Entry
      title={t.lock.title}
      hint={showPassword ? me?.email : mode === 'pin' ? t.lock.subtitle : undefined}
    >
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
        {!showPassword && mode === 'pin' && (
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
