import { useState } from 'react';
import { b64u } from '@terafolio/shared';
import { submit } from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { PasswordField } from '../../ui';
import { refreshMe } from '../auth/auth-state';
import { Form, NewPassword, useAction } from '../forms';
import { passwordUpdate } from '../recovery/password';

export function ChangePasswordSheet({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  async function save() {
    const me = await refreshMe();
    const update = await vault.withDekRaw(async (raw) => {
      const { authKey } = await passwordKeys(current, b64u.decode(me.kdfSalt), me.kdfParams);
      try {
        return {
          currentAuthKey: b64u.encode(authKey),
          ...(await passwordUpdate(me.userId, raw, password)),
        };
      } finally {
        authKey.fill(0);
      }
    });
    await submit('/auth/password/change', update);
    onDone();
  }
  return (
    <Form action={action} submit={save} label={t.common.save}>
      <PasswordField
        label={t.security.currentPassword}
        isRequired
        value={current}
        onChange={setCurrent}
      />
      <NewPassword value={password} onChange={setPassword} />
    </Form>
  );
}
