import { useEffect, useState } from 'react';
import { t } from '../../text/ro';
import { FactorField, Form, useAction, type Factor } from '../forms';
import { BackupCodesScreen } from '../onboarding/BackupCodesScreen';
import { ConfirmTotp, setupTotp } from '../onboarding/Setup2faScreen';

export function Reconfigure2faSheet({
  onDone,
  onLockChange,
}: {
  onDone: () => void;
  onLockChange?: (locked: boolean) => void;
}) {
  const [factor, setFactor] = useState<Factor>({ totp: '' });
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof setupTotp>>>();
  const [codes, setCodes] = useState<string[]>();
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
        <ConfirmTotp setup={setup} onDone={setCodes} />
      </div>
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
