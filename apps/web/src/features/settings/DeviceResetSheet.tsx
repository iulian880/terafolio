import { useState } from 'react';
import { submit } from '../../api/client';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { EmailCode, Form, FormError, NewPassword, useAction } from '../forms';
import { passwordUpdate } from '../recovery/password';

export function DeviceResetSheet({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<'request' | 'code' | 'password'>('request');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  async function request() {
    await submit('/auth/device-reset/request');
    setStep('code');
  }
  async function reset() {
    const userId = vault.userId;
    if (!userId) throw new FormError(t.errors.unauthorized);
    const update = await vault.withDekRaw((raw) => passwordUpdate(userId, raw, password));
    await submit('/auth/device-reset/complete', { code, ...update });
    onDone();
  }
  if (step === 'request')
    return (
      <Form action={action} submit={request} label={t.recovery.sendEmailCode}>
        <p>{t.security.resetHint}</p>
      </Form>
    );
  if (step === 'code')
    return (
      <Form action={action} submit={async () => setStep('password')} disabled={code.length !== 8}>
        <EmailCode value={code} onChange={setCode} />
      </Form>
    );
  return (
    <Form action={action} submit={reset} label={t.recovery.submit} disabled={code.length !== 8}>
      {action.error && <EmailCode value={code} onChange={setCode} />}
      <NewPassword value={password} onChange={setPassword} />
    </Form>
  );
}
