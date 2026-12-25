import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  aadWrap,
  b64u,
  InvalidCodeError,
  LoginResponse,
  RecoveryStartResponse,
  type RecoveryCompleteBody,
} from '@terafolio/shared';
import { ApiError, api, NetworkError } from '../../api/client';
import { newRecoveryBundle } from '../../crypto/account';
import { DecryptError } from '../../crypto/aead';
import { unwrapDek } from '../../crypto/dek';
import { parseRecoveryCode, recoveryKek } from '../../crypto/recovery';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Banner, PasswordField } from '../../ui';
import { advance, openVault, rememberSession } from '../auth/auth-state';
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
import { EmailCodeChoice } from '../onboarding/EmailCodeChoice';
import { RecoveryKitScreen } from '../onboarding/RecoveryKitScreen';
import { passwordUpdate } from './password';
import { RequestCode } from './RequestCode';

type Verified = { userId: string; code: string };
/** The request, plus the new recovery code, which is in the body only when it goes by email. */
type Pending = { body: RecoveryCompleteBody; recoveryCode: string };

/** 4xx other than timeout and rate limiting: retrying the same body cannot succeed. */
function isPermanentRejection(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.status >= 400 &&
    e.status < 500 &&
    e.status !== 408 &&
    e.status !== 429
  );
}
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
        (await api.post(
          '/auth/recovery/start',
          { email, code, ...('totp' in factor && !factor.totp ? {} : factor) },
          RecoveryStartResponse,
        ));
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
      disabled={
        !verified &&
        (code.length !== 8 ||
          ('totp' in factor && factor.totp.length > 0 && factor.totp.length !== 6))
      }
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
      {!verified && (
        <>
          <p className="muted">
            Completează codul de mai jos doar dacă ai activat autentificarea în doi pași.
          </p>
          <FactorField value={factor} onChange={setFactor} />
        </>
      )}
    </Form>
  );
}

export function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [verified, setVerified] = useState<Verified>();
  const [password, setPassword] = useState('');
  // Holds the pending request (new authKey, wrapped keys and R) so a retry resends the same body.
  const [pending, setPending] = useState<Pending>();
  const [emailCode, setEmailCode] = useState(false);
  const [display, setDisplay] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const action = useAction();
  // Each lock or unmount starts a new flow; steps still running for an older flow stop there.
  const flow = useRef(0);
  const mounted = useRef(false);
  const key = useRef<Uint8Array | null>(null);
  const live = (id: number) => mounted.current && flow.current === id;
  useLayoutEffect(() => {
    mounted.current = true;
    function clear() {
      flow.current++;
      key.current?.fill(0);
      key.current = null;
    }
    const off = vault.onLock(() => {
      clear();
      // Another tab locked or signed out: drop every secret of this attempt and start over.
      setEmail('');
      setVerified(undefined);
      setPassword('');
      setPending(undefined);
      setEmailCode(false);
      setDisplay('');
      action.setError('');
      setInterrupted(true);
    });
    return () => {
      off();
      mounted.current = false;
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setError is stable for the screen's life
  }, []);
  function remember(id: number, details: Verified, raw: Uint8Array) {
    if (!live(id)) {
      raw.fill(0);
      return;
    }
    key.current = raw;
    setVerified(details);
  }
  async function complete() {
    const id = flow.current;
    const raw = key.current;
    if (!verified || !raw) return;
    let request = pending;
    if (!request) {
      const update = await passwordUpdate(verified.userId, raw, password);
      if (!live(id)) return;
      const bundle = await newRecoveryBundle(verified.userId, raw);
      if (!live(id)) return;
      const body: RecoveryCompleteBody = {
        email,
        code: verified.code,
        requestId: crypto.randomUUID(),
        ...update,
        newRecoverySalt: b64u.encode(bundle.recoverySalt),
        newWrappedDekRecovery: bundle.wrappedDekRecovery,
        ...(emailCode ? { newRecoveryCode: bundle.display } : {}),
      };
      request = { body, recoveryCode: bundle.display };
      setPassword('');
      setPending(request);
    }
    for (let attempt = 0; live(id); attempt++) {
      try {
        const result = await api.post('/auth/recovery/complete', request.body, LoginResponse);
        // The session is this account's from here on; its vault opens after the new code is saved.
        // Not waited for: the server already replaced the old code, so the new one must show.
        void rememberSession(result.userId);
        if (result.userId !== verified.userId) throw new FormError(t.errors.unauthorized);
        if (live(id)) {
          setPending(undefined);
          setDisplay(request.recoveryCode);
        }
        return;
      } catch (e) {
        // A permanent refusal (expired code, wrong proof...) makes the pending body useless:
        // drop it so the next attempt derives a fresh request instead of replaying a dead one.
        if (isPermanentRejection(e) && live(id)) setPending(undefined);
        if (!(e instanceof NetworkError) || attempt >= 3) throw e;
      }
    }
  }
  async function finish() {
    const id = flow.current;
    const raw = key.current;
    if (!verified || !live(id)) return;
    if (raw) {
      // openVault zeroes what it is given on failure; keep the original so the step can be retried.
      await openVault(verified.userId, email, raw.slice());
      if (!live(id)) {
        if (vault.userId === verified.userId) await vault.lock();
        return;
      }
      raw.fill(0);
      key.current = null;
    }
    await advance();
  }
  if (display)
    return (
      <Entry title={t.onboarding.recoveryStepTitle}>
        <RecoveryKitScreen email={email} display={display} emailed={emailCode} onDone={finish} />
      </Entry>
    );
  const id = flow.current;
  return (
    <Entry title={t.recovery.title}>
      {interrupted && <Banner tone="warning">{t.security.interrupted}</Banner>}
      {!email ? (
        <>
          <p className="intro">{t.security.recoverHint}</p>
          <RequestCode
            path="/auth/recovery/request"
            onSent={(value) => {
              setInterrupted(false);
              setEmail(value);
            }}
          />
        </>
      ) : !verified ? (
        <VerifyRecovery email={email} onVerified={(details, raw) => remember(id, details, raw)} />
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
              <EmailCodeChoice
                checked={emailCode}
                isDisabled={action.busy}
                onChange={setEmailCode}
              />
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
