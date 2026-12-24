import { b64u, isDeleteConfirmation } from '@terafolio/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { apiDelete } from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { t } from '../../text/ro';
import { Banner, Button, PasswordField, TextField, toast } from '../../ui';
import { accountDeleted, refreshMe } from '../auth/auth-state';
import { useAction } from '../forms';

const a = t.account;

export function DeleteAccountScreen() {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const action = useAction();
  const ready = password.length > 0 && isDeleteConfirmation(confirmation);

  async function remove() {
    const me = await refreshMe();
    const { authKey } = await passwordKeys(password, b64u.decode(me.kdfSalt), me.kdfParams);
    try {
      await apiDelete('/account', { authKey: b64u.encode(authKey), confirmation }, z.void());
    } finally {
      authKey.fill(0);
    }
    setPassword('');
    await accountDeleted();
    toast(a.deletedToast, { tone: 'info' });
  }

  return (
    <form
      className="stack tf-delete-account"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void action.run(remove);
      }}
    >
      <h2>{a.title}</h2>
      <Banner tone="danger" title={a.warningTitle}>
        {a.consequences}
      </Banner>
      <p className="muted">
        {a.backupHint} <Link to="/setari/backup">{a.backupLink}</Link>
      </p>
      <p className="muted">
        <Link to="/setari/server">{t.serverView.title}</Link>
      </p>
      <PasswordField label={a.passwordLabel} value={password} onChange={setPassword} isRequired />
      <TextField
        label={a.confirmLabel}
        description={a.confirmHint}
        value={confirmation}
        onChange={setConfirmation}
        autoComplete="off"
        isRequired
      />
      {action.error && <Banner tone="danger">{action.error}</Banner>}
      <div className="actions">
        <Button type="submit" variant="danger" isDisabled={!ready} loading={action.busy}>
          {a.deleteAction}
        </Button>
      </div>
    </form>
  );
}
