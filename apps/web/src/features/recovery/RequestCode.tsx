import { useState } from 'react';
import { submit } from '../../api/client';
import { t } from '../../text/ro';
import { Email, Form, useAction } from '../forms';

export function RequestCode({
  path,
  onSent,
}: {
  path: '/auth/recovery/request' | '/auth/2fa/lost/request';
  onSent: (email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const action = useAction();
  async function send() {
    const address = email.trim().toLowerCase();
    await submit(path, { email: address });
    onSent(address);
  }
  return (
    <Form action={action} submit={send} label={t.recovery.sendEmailCode}>
      <Email value={email} onChange={setEmail} />
    </Form>
  );
}
