import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { b64u, LEGAL_VERSION, type RememberDevice } from '@terafolio/shared';
import { RememberDeviceField } from '../auth/RememberDeviceField';
import { api } from '../../api/client';
import { createAccountKeys } from '../../crypto/account';
import { t } from '../../text/ro';
import { advance, openVault } from '../auth/auth-state';
import { Entry, Form, NewPassword, Email, useAction } from '../forms';
import { LegalConsent } from '../legal/LegalConsent';
export function RegisterScreen() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const [terms, setTerms] = useState(false),
    [express, setExpress] = useState(false);
  const action = useAction();
  const [rememberDevice, setRememberDevice] = useState<RememberDevice>();
  async function register() {
    const address = email.trim().toLowerCase();
    const keys = await createAccountKeys(password);
    try {
      await api.post(
        '/auth/register',
        {
          email: address,
          userId: keys.userId,
          authKey: b64u.encode(keys.authKey),
          dekProof: b64u.encode(keys.dekProof),
          kdfSalt: b64u.encode(keys.kdfSalt),
          kdfParams: keys.kdfParams,
          wrappedDekPassword: keys.wrappedDekPassword,
          termsVersion: LEGAL_VERSION,
          rememberDevice,
        },
        z.object({ stage: z.literal('onboarding') }),
      );
      await openVault(keys.userId, address, keys.dekRaw);
    } catch (e) {
      keys.dekRaw.fill(0);
      throw e;
    } finally {
      keys.authKey.fill(0);
      keys.dekProof.fill(0);
    }
    await advance();
  }
  return (
    <Entry step={1} title={t.access.signUp} hint={t.auth.registerSubtitle} legal={false}>
      <Form
        action={action}
        submit={register}
        label={action.busy ? t.access.generate : t.auth.registerSubmit}
        disabled={password.length < 12 || !terms || !express}
      >
        <Email value={email} onChange={setEmail} />
        <NewPassword value={password} onChange={setPassword} />
        <RememberDeviceField value={rememberDevice} onChange={setRememberDevice} />
        <LegalConsent terms={terms} express={express} onTerms={setTerms} onExpress={setExpress} />
      </Form>
      <div className="entry-links">
        <Link to="/autentificare">{t.auth.switchToLogin}</Link>
      </div>
    </Entry>
  );
}
