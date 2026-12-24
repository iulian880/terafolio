import { useEffect, useState } from 'react';
import { t } from '../../text/ro';
import { b64u } from '@terafolio/shared';
import { passwordKeys } from '../../crypto/kdf';
import { PasswordField } from '../../ui';
import { useSession, refreshMe } from '../auth/auth-state';
import { FactorField, Form, useAction, type Factor } from '../forms';
import { BackupCodesScreen } from '../onboarding/BackupCodesScreen';
import { ConfirmTotp, setupTotp, useTotpEnrollment } from '../onboarding/Setup2faScreen';

export function Reconfigure2faSheet({
  onDone,
  onLockChange,
}: {
  onDone: () => void;
  onLockChange?: (locked: boolean) => void;
}) {
  const [factor, setFactor] = useState<Factor>({ totp: '' });
  const [password, setPassword] = useState('');
  const enroll = useSession((s) => s.me?.totpEnabled === false);
  const { setup, setSetup, codes, confirmed } = useTotpEnrollment();
  const action = useAction();
  useEffect(() => {
    onLockChange?.(Boolean(codes));
    return () => onLockChange?.(false);
  }, [codes, onLockChange]);
  if (codes) return <BackupCodesScreen codes={codes} onDone={onDone} />;
  if (setup)
    return (
      <div className="stack">
        <p>{t.onboarding.totpStepDescription}</p>
        <ConfirmTotp setup={setup} onDone={confirmed} />
      </div>
    );
  if (enroll)
    return (
      <Form
        action={action}
        submit={async () => {
          const me = await refreshMe();
          const { authKey } = await passwordKeys(password, b64u.decode(me.kdfSalt), me.kdfParams);
          try {
            setSetup(await setupTotp({ authKey: b64u.encode(authKey) }));
            setPassword('');
          } finally {
            authKey.fill(0);
          }
        }}
      >
        <p>
          Confirmă parola, apoi scanează codul QR. Celelalte dispozitive vor fi deconectate după
          activare.
        </p>
        <PasswordField
          label={t.security.currentPassword}
          isRequired
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
      </Form>
    );
  return (
    <Form
      action={action}
      submit={async () => setSetup(await setupTotp(factor))}
      disabled={'totp' in factor && factor.totp.length !== 6}
    >
      <p>{t.security.verifyFactor}</p>
      <FactorField value={factor} onChange={setFactor} />
    </Form>
  );
}
