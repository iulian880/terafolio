import { useState } from 'react';
import type { RememberDevice } from '@terafolio/shared';
import { RememberDeviceField } from './RememberDeviceField';
import { Link } from 'react-router';
import { PasswordField, Button } from '../../ui';
import { ApiError } from '../../api/client';
import { signIn } from './auth-state';
import { Entry, Email, Form, useAction, FactorField, FormError, type Factor } from '../forms';
import { t } from '../../text/ro';
import { useOnIdle } from '../../lock/use-on-idle';
import './entry.css';

export function LoginScreen() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const [factor, setFactor] = useState<Factor>();
  const [remember, setRemember] = useState<RememberDevice>();
  const action = useAction();
  useOnIdle(() => {
    setEmail('');
    setPassword('');
    setRemember(undefined);
    setFactor(undefined);
    action.setError('');
  });
  async function login() {
    try {
      await signIn(email.trim().toLowerCase(), password, factor, remember);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'totp_required') {
        setFactor({ totp: '' });
        return;
      }
      if (factor && e instanceof ApiError && e.code === 'invalid_credentials')
        throw new FormError(t.access.invalidFactor);
      throw e;
    }
  }
  return (
    <Entry
      title={factor ? t.access.second : t.auth.loginTitle}
      hint={factor ? t.access.secondHint : t.auth.loginSubtitle}
    >
      <Form
        action={action}
        submit={login}
        label={t.auth.loginSubmit}
        disabled={!!factor && 'totp' in factor && factor.totp.length !== 6}
      >
        {factor ? (
          <FactorField value={factor} onChange={setFactor} />
        ) : (
          <>
            <Email value={email} onChange={setEmail} />
            <PasswordField
              isRequired
              label={t.auth.passwordLabel}
              value={password}
              onChange={setPassword}
            />
            <div className="entry-tools">
              <RememberDeviceField value={remember} onChange={setRemember} />
              <Link to="/recuperare">{t.access.forgot}</Link>
            </div>
          </>
        )}
      </Form>
      <div className="entry-links">
        {factor ? (
          <>
            <Button
              variant="ghost"
              onPress={() => {
                setFactor(undefined);
                action.setError('');
              }}
            >
              {t.common.back}
            </Button>
            <Link to="/2fa-pierdut">{t.access.lost}</Link>
          </>
        ) : (
          <>
            <Link to="/inregistrare">{t.auth.switchToRegister}</Link>
            <Link to="/bun-venit">{t.auth.whatIs}</Link>
          </>
        )}
      </div>
    </Entry>
  );
}
