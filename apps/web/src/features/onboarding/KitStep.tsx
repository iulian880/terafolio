import { useState } from 'react';
import { b64u } from '@dc/shared';
import { submit } from '../../api/client';
import { newRecoveryBundle } from '../../crypto/account';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Entry, Form, useAction } from '../forms';
import { advance, useSession, markPending } from '../auth/auth-state';
import { RecoveryKitScreen } from './RecoveryKitScreen';
export function GenerateKit({
  email,
  onDone,
}: {
  email: string;
  onDone: () => void | Promise<void>;
}) {
  const action = useAction();
  const [display, setDisplay] = useState('');
  async function generate() {
    const userId = vault.userId;
    if (!userId) throw Error('locked');
    const bundle = await vault.withDekRaw((raw) => newRecoveryBundle(userId, raw));
    const proof = await vault.dekProof();
    try {
      await markPending('kit', true);
      await submit('/recovery-code/rotate', {
        recoveryCode: bundle.display,
        dekProof: b64u.encode(proof),
        recoverySalt: b64u.encode(bundle.recoverySalt),
        wrappedDekRecovery: bundle.wrappedDekRecovery,
      });
      setDisplay(bundle.display);
    } finally {
      proof.fill(0);
    }
  }
  return display ? (
    <RecoveryKitScreen
      email={email}
      display={display}
      onDone={async () => {
        await markPending('kit', false);
        await onDone();
      }}
    />
  ) : (
    <Form action={action} submit={generate} label={t.access.newKit}>
      <p>{t.access.newKitInfo}</p>
      <p className="muted">{t.kit.warning}</p>
    </Form>
  );
}
export function KitStep() {
  const me = useSession((s) => s.me);
  return (
    <Entry step={5} title={t.onboarding.recoveryStepTitle}>
      <GenerateKit email={me?.email ?? ''} onDone={() => advance()} />
    </Entry>
  );
}
