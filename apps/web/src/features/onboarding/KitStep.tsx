import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { b64u } from '@terafolio/shared';
import { submit } from '../../api/client';
import { newRecoveryBundle } from '../../crypto/account';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Entry, Form, useAction } from '../forms';
import { advance, useSession, markPending } from '../auth/auth-state';
import { EmailCodeChoice } from './EmailCodeChoice';
import { RecoveryKitScreen } from './RecoveryKitScreen';
export function GenerateKit({
  email,
  onDone,
  onLockChange,
}: {
  email: string;
  onDone: () => void | Promise<void>;
  onLockChange?: (locked: boolean) => void;
}) {
  const action = useAction();
  const [display, setDisplay] = useState('');
  const [emailCode, setEmailCode] = useState(false);
  useEffect(() => {
    onLockChange?.(Boolean(display));
    return () => onLockChange?.(false);
  }, [display, onLockChange]);
  async function generate() {
    const userId = vault.userId;
    if (!userId) throw Error('locked');
    const bundle = await vault.withDekRaw((raw) => newRecoveryBundle(userId, raw));
    const proof = await vault.dekProof();
    try {
      await markPending('kit', true);
      await submit('/recovery-code/rotate', {
        ...(emailCode ? { recoveryCode: bundle.display } : {}),
        dekProof: b64u.encode(proof),
        recoverySalt: b64u.encode(bundle.recoverySalt),
        wrappedDekRecovery: bundle.wrappedDekRecovery,
      });
      setDisplay(bundle.display);
    } catch (e) {
      await markPending('kit', false).catch(() => {});
      throw e;
    } finally {
      proof.fill(0);
    }
  }
  return display ? (
    <RecoveryKitScreen
      email={email}
      display={display}
      emailed={emailCode}
      onDone={async () => {
        await markPending('kit', false);
        await onDone();
      }}
    />
  ) : (
    <Form action={action} submit={generate} label={t.access.newKit}>
      <p>{t.access.newKitInfo}</p>
      <p className="muted">{t.kit.warning}</p>
      <EmailCodeChoice checked={emailCode} isDisabled={action.busy} onChange={setEmailCode} />
    </Form>
  );
}
export function KitStep() {
  const me = useSession((s) => s.me);
  if (!vault.isUnlocked()) return <Navigate to="/deblocare?mod=parola" replace />;
  return (
    <Entry step={3} title={t.onboarding.recoveryStepTitle}>
      <GenerateKit email={me?.email ?? ''} onDone={() => advance()} />
    </Entry>
  );
}
