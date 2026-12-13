import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { b64u } from '@dc/shared';
import { api } from '../../api/client';
import { createAccountKeys } from '../../crypto/account';
import { t } from '../../text/ro';
import { advance, openVault } from '../auth/auth-state';
import { Entry, Form, NewPassword, Email, useAction } from '../forms';
export function RegisterScreen() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const action = useAction();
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
    <Entry step={1} title={t.access.signUp} hint={t.auth.registerSubtitle}>
      <Form
        action={action}
        submit={register}
        label={action.busy ? t.access.generate : t.auth.registerSubmit}
        disabled={password.length < 12}
      >
        <Email value={email} onChange={setEmail} />
        <NewPassword value={password} onChange={setPassword} />
      </Form>
      <div className="entry-links">
        <Link to="/autentificare">{t.auth.switchToLogin}</Link>
      </div>
    </Entry>
  );
}
