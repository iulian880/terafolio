import { useEffect, useState } from 'react';
import { TotpConfirmResponse } from '@terafolio/shared';
import { api } from '../../api/client';
import { t } from '../../text/ro';
import { CodeInput } from '../../ui';
import { Form, useAction } from '../forms';
import { BackupCodesScreen } from '../onboarding/BackupCodesScreen';

export function RegenerateBackupCodesSheet({
  onDone,
  onLockChange,
}: {
  onDone: () => void;
  onLockChange?: (locked: boolean) => void;
}) {
  const [totp, setTotp] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const action = useAction();
  useEffect(() => {
    onLockChange?.(Boolean(codes));
    return () => onLockChange?.(false);
  }, [codes, onLockChange]);
  async function regenerate() {
    const result = await api.post(
      '/auth/2fa/backup-codes/regenerate',
      { totp },
      TotpConfirmResponse,
    );
    setCodes(result.backupCodes);
  }
  if (codes) return <BackupCodesScreen codes={codes} onDone={onDone} />;
  return (
    <Form action={action} submit={regenerate} disabled={totp.length !== 6}>
      <p>{t.security.backupsWarning}</p>
      <CodeInput length={6} label={t.auth.totpLabel} value={totp} onChange={setTotp} />
    </Form>
  );
}
