import { liveQuery } from 'dexie';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../text/ro';
import { PasswordField, Button, Spinner } from '../../ui';
import { pulse } from '../../ui/haptics';
import { useSession, unlockPassword, advance, enter, refreshMe, boot } from './auth-state';
import { unlockPasskey } from '../../local/passkey';
import { unlockWithPin } from '../../local/pin';
import { localDb } from '../../local/db';
import { vault } from '../../local/vault';
import { unlockDevice } from '../../local/shortcut';
import { ApiError } from '../../api/client';
import { isWholePin, PinPad } from './PinPad';
import { useOnIdle } from '../../lock/use-on-idle';
import { Entry, Form, useAction, useCountdown, FormError } from '../forms';
export function UnlockScreen() {
  const { me, route } = useSession();
  const [passkeyOwner, setPasskeyOwner] = useState<string>();
  const request = useRef<AbortController | null>(null);
  const [password, setPassword] = useState(false);
  const [mode, setMode] = useState<'pin' | 'device'>();
  const showPassword = password || route.includes('parola');
  const [value, setValue] = useState('');
  const [digits, setDigits] = useState<number>();
  const timer = useCountdown(),
    action = useAction();
  useLayoutEffect(() => {
    const cancel = () => request.current?.abort();
    const off = vault.onLock(cancel);
    return () => {
      off();
      cancel();
    };
  }, [showPassword, me?.userId, me?.stage, route]);
  useOnIdle(() => {
    request.current?.abort();
    setValue('');
    action.setError('');
  });
  useEffect(() => {
    if (showPassword) return;
    let live = true;
    void Promise.all([
      localDb.device.get('pin'),
      localDb.meta.get('userId'),
      me?.stage === 'full' && localDb.shortcut.get(me.userId),
    ])
      .then(([pin, owner, device]) => {
        if (!live) return;
        if (pin && pin.userId === owner?.value && (!me || pin.userId === me.userId)) {
          setPasskeyOwner(
            pin.passkey && typeof PublicKeyCredential !== 'undefined' ? pin.userId : undefined,
          );
          setDigits(pin.digits);
          setMode('pin');
        } else if (device) setMode('device');
        else setPassword(true);
      })
      .catch(() => {
        if (live) setPassword(true);
      });
    return () => {
      live = false;
    };
  }, [showPassword, me]);
  // Another tab can set a PIN of another length while this screen waits.
  useEffect(() => {
    if (showPassword) return;
    const stored = liveQuery(() => localDb.device.get('pin')).subscribe({
      next: (pin) => {
        setDigits(pin?.digits);
        setValue((typed) => typed.slice(0, pin?.digits));
      },
      error: () => setPassword(true),
    });
    return () => stored.unsubscribe();
  }, [showPassword]);
  async function unlockWithPasskey() {
    if (me?.stage !== 'full' || passkeyOwner !== me.userId) return;
    const userId = me.userId;
    const epoch = vault.epoch;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const isCurrent = () => {
      const state = useSession.getState();
      return (
        !state.signingOut &&
        state.route === '/deblocare' &&
        state.me?.stage === 'full' &&
        state.me.userId === userId
      );
    };
    try {
      await unlockPasskey(userId, { signal, isCurrent });
    } catch {
      if (signal.aborted || !isCurrent() || vault.epoch !== epoch) return;
      throw new FormError('Deblocarea nu a fost confirmată. Reîncearcă sau folosește PIN-ul.');
    } finally {
      if (request.current === controller) request.current = null;
    }
    if (!vault.isUnlocked() || vault.epoch !== epoch || vault.userId !== userId) return;
    if (signal.aborted || !isCurrent()) {
      await vault.lock();
      return;
    }
    pulse();
    await enter();
  }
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
    if (result.status === 'ok') {
      await enter();
      return;
    }
    if (result.status === 'wiped') {
      setPassword(true);
      throw new FormError(t.lock.pinLockedOut);
    }
    if (result.status === 'wrong')
      throw new FormError(t.access.attempts(result.attemptsLeftBeforeCooldown));
    if (result.status === 'cooldown') timer.start(result.retryInMs);
  }
  if (!showPassword && !mode)
    return (
      <main className="tf-auth-page">
        <Spinner label={t.app.loading} />
      </main>
    );
  if (!showPassword && mode === 'device') {
    return (
      <main className="tf-auth-page tf-open-vault">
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
          {me?.stage === 'full' && me.userId === passkeyOwner && (
            <Button
              isDisabled={action.busy || timer.seconds > 0}
              onPress={() => void action.run(unlockWithPasskey)}
            >
              Deblochează cu dispozitivul
            </Button>
          )}
          <Form
            action={action}
            submit={unlock}
            ownSubmit
            disabled={timer.seconds > 0 || !isWholePin(value, digits)}
          >
            <PinPad
              value={value}
              onChange={setValue}
              digits={digits}
              disabled={timer.seconds > 0}
              busy={action.busy}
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
              request.current?.abort();
              setValue('');
              setPassword(true);
              action.setError('');
            }}
          >
            {t.lock.usePassword}
          </Button>
        )}
        <Link to="/recuperare">{t.access.forgot}</Link>
        <Link to="/autentificare" state={{ switchAccount: true }}>
          {t.access.other}
        </Link>
      </div>
    </Entry>
  );
}
