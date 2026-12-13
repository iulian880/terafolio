import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  aadWrap,
  b64u,
  InvalidCodeError,
  LoginResponse,
  RecoveryStartResponse,
  type RecoveryCompleteBody,
} from '@dc/shared';
import { ApiError, api, NetworkError } from '../../api/client';
import { newRecoveryBundle } from '../../crypto/account';
import { DecryptError } from '../../crypto/aead';
import { unwrapDek } from '../../crypto/dek';
import { parseRecoveryCode, recoveryKek } from '../../crypto/recovery';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { PasswordField } from '../../ui';
import { advance, openVault } from '../auth/auth-state';
import {
  EmailCode,
  Entry,
  FactorField,
  Form,
  FormError,
  NewPassword,
  useAction,
  type Factor,
} from '../forms';
import { RecoveryKitScreen } from '../onboarding/RecoveryKitScreen';
import { passwordUpdate } from './password';
import { RequestCode } from './RequestCode';

type Verified = { userId: string; code: string };
function VerifyRecovery({
  email,
  onVerified,
}: {
  email: string;
  onVerified: (verified: Verified, raw: Uint8Array) => void;
}) {
  const [code, setCode] = useState('');
  const [display, setDisplay] = useState('');
  const [factor, setFactor] = useState<Factor>({ totp: '' });
  // The server consumes the factor once. A mistyped kit code can be retried locally.
  const [verified, setVerified] = useState<{ code: string; start: RecoveryStartResponse }>();
  const action = useAction();
  async function verify() {
    let recovery: Uint8Array | undefined;
    try {
      recovery = parseRecoveryCode(display);
      const start =
        verified?.start ??
        (await api.post('/auth/recovery/start', { email, code, ...factor }, RecoveryStartResponse));
      if (!verified) setVerified({ code, start });
      const kek = await recoveryKek(recovery, b64u.decode(start.recoverySalt));
      const raw = await unwrapDek(kek, start.wrappedDekRecovery, aadWrap(start.userId, 'recovery'));
      onVerified({ userId: start.userId, code: verified?.code ?? code }, raw);
    } catch (e) {
      if (e instanceof DecryptError || e instanceof InvalidCodeError)
        throw new FormError(t.security.wrongCode);
      if (e instanceof ApiError && e.code === 'invalid_credentials')
        throw new FormError(t.access.invalidFactor);
      throw e;
    } finally {
      recovery?.fill(0);
    }
  }
  return (
    <Form
      action={action}
      submit={verify}
      disabled={!verified && (code.length !== 8 || ('totp' in factor && factor.totp.length !== 6))}
    >
      {!verified && (
        <>
          <p>{t.access.sent(email)}</p>
          <EmailCode value={code} onChange={setCode} />
        </>
      )}
      <PasswordField
        label={t.recovery.codeLabel}
        isRequired
        autoComplete="off"
        value={display}
        onChange={setDisplay}
      />
      {!verified && <FactorField value={factor} onChange={setFactor} />}
    </Form>
  );
}

export function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [verified, setVerified] = useState<Verified>();
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState<RecoveryCompleteBody>();
  const [display, setDisplay] = useState('');
  const action = useAction();
  const active = useRef(false);
  const key = useRef<Uint8Array | null>(null);
  useLayoutEffect(() => {
    active.current = true;
    function clear() {
      active.current = false;
      key.current?.fill(0);
      key.current = null;
    }
    const off = vault.onLock(clear);
    return () => {
      off();
      clear();
    };
  }, []);
  function remember(details: Verified, raw: Uint8Array) {
    if (!active.current) {
      raw.fill(0);
      return;
    }
    key.current = raw;
    setVerified(details);
  }
  async function complete() {
    const raw = key.current;
    if (!verified || !raw) return;
    let body = pending;
    if (!body) {
      const update = await passwordUpdate(verified.userId, raw, password);
      if (!active.current) return;
      const bundle = await newRecoveryBundle(verified.userId, raw);
      if (!active.current) return;
      body = {
        email,
        code: verified.code,
        requestId: crypto.randomUUID(),
        ...update,
        newRecoverySalt: b64u.encode(bundle.recoverySalt),
        newWrappedDekRecovery: bundle.wrappedDekRecovery,
        newRecoveryCode: bundle.display,
      };
      setPassword('');
      setPending(body);
    }
    for (let attempt = 0; active.current; attempt++) {
      try {
        const result = await api.post('/auth/recovery/complete', body, LoginResponse);
        if (result.stage !== 'full' || result.userId !== verified.userId)
          throw new FormError(t.errors.unauthorized);
        if (active.current) {
          setPending(undefined);
          setDisplay(body.newRecoveryCode);
        }
        return;
      } catch (e) {
        if (!(e instanceof NetworkError) || attempt >= 3) throw e;
      }
    }
  }
  async function finish() {
    if (!verified || !active.current) return;
    const raw = key.current;
    if (raw) {
      await openVault(verified.userId, email, raw);
      if (!active.current) {
        if (vault.userId === verified.userId) await vault.lock();
        return;
      }
      // Ownership passes to the vault only after the persistent account check.
      key.current = null;
    }
    await advance();
  }
  if (display)
    return (
      <Entry title={t.onboarding.recoveryStepTitle}>
        <RecoveryKitScreen email={email} display={display} onDone={finish} />
      </Entry>
    );
  return (
    <Entry title={t.recovery.title}>
      {!email ? (
        <>
          <p className="intro">{t.security.recoverHint}</p>
          <RequestCode path="/auth/recovery/request" onSent={setEmail} />
        </>
      ) : !verified ? (
        <VerifyRecovery email={email} onVerified={remember} />
      ) : (
        <Form
          action={action}
          submit={complete}
          label={pending ? t.common.retry : t.recovery.submit}
        >
          {pending ? (
            <p>{t.security.retryHint}</p>
          ) : (
            <>
              <p>{t.security.rotateHint}</p>
              <NewPassword value={password} onChange={setPassword} />
            </>
          )}
        </Form>
      )}
      <div className="entry-links">
        <Link to="/autentificare">{t.access.login}</Link>
      </div>
    </Entry>
  );
}
