import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, NetworkError } from '../api/client';
import { ONBOARDING_STEPS, t } from '../text/ro';
import { Button, Banner, PasswordField, TextField, CodeInput, Icon } from '../ui';
import { ContactLinks } from './contact/ContactLinks';
import { LegalLinks } from './legal/LegalLinks';
export class FormError extends Error {}
export function explain(err: unknown) {
  if (err instanceof FormError) return err.message;
  if (err instanceof ApiError)
    return err.retryAfterSec ? t.access.wait(err.retryAfterSec) : t.errors[err.code];
  if (err instanceof NetworkError) return t.errors.network;
  return t.errors.unknown;
}
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  async function run(action: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(explain(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
export function Entry({
  title,
  hint,
  step,
  optional = false,
  legal = true,
  children,
}: {
  title: string;
  hint?: string;
  step?: number;
  /** An extra screen inside a step, such as two-factor setup; it never changes the count. */
  optional?: boolean;
  /** Links to the legal documents; off where the consent boxes already link to them. */
  legal?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="entry">
      <div className="entry-cover" aria-hidden="true">
        <div className="brand">
          <img src="/icons/icon.svg" width="46" height="46" alt="" />
          {t.app.name}
        </div>
        <div className="book-art">
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} />
          ))}
        </div>
        <p>
          <Icon name="lock" />
          {t.access.privacy}
        </p>
      </div>
      <div className="entry-pages">
        <section className="entry-form">
          <div className="brand mobile-brand">
            <img src="/icons/icon.svg" width="38" height="38" alt="" />
            {t.app.name}
          </div>
          {step && (
            <div className="progress">
              {t.access.progress(step, optional)}
              <progress value={step} max={ONBOARDING_STEPS} />
            </div>
          )}
          <h1>{title}</h1>
          {hint && <p className="intro">{hint}</p>}
          {children}
          <p className="entry-help">
            {t.contact.help} <ContactLinks />
          </p>
          {legal && <LegalLinks newTab />}
        </section>
      </div>
    </main>
  );
}
export function Form({
  children,
  action,
  submit,
  label = t.common.continue,
  disabled = false,
  ownSubmit = false,
}: {
  children?: ReactNode;
  action: ReturnType<typeof useAction>;
  submit: () => Promise<unknown>;
  label?: string;
  disabled?: boolean;
  /** The children render their own submit control (e.g. the PIN keypad's OK key). */
  ownSubmit?: boolean;
}) {
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) void action.run(submit);
      }}
    >
      {children}
      {action.error && <Banner tone="danger">{action.error}</Banner>}
      {!ownSubmit && (
        <Button
          type="submit"
          variant="primary"
          size="lg"
          isDisabled={disabled}
          loading={action.busy}
        >
          {label}
        </Button>
      )}
    </form>
  );
}
export function Email({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <TextField
      type="email"
      autoComplete="email"
      name="email"
      value={value}
      onChange={onChange}
      isRequired
      label={t.auth.emailLabel}
      placeholder={t.auth.emailPlaceholder}
    />
  );
}
export function NewPassword({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [repeat, setRepeat] = useState('');
  return (
    <>
      <PasswordField
        label={t.auth.newPasswordLabel}
        autoComplete="new-password"
        isRequired
        minLength={12}
        value={value}
        onChange={onChange}
        description={t.access.minimum(value.length)}
      />
      <PasswordField
        label={t.auth.confirmPasswordLabel}
        autoComplete="new-password"
        isRequired
        value={repeat}
        onChange={setRepeat}
        validate={(v) => v === value || t.access.mismatch}
      />
    </>
  );
}
export function NewPin({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <>
      <PasswordField
        label={t.lock.pinLabel}
        autoComplete="off"
        inputMode="numeric"
        pattern="[0-9]{4,12}"
        maxLength={12}
        isRequired
        value={value}
        onChange={(v) => onChange(v.replace(/\D/g, ''))}
      />
      <PasswordField
        label={t.access.pinAgain}
        autoComplete="off"
        inputMode="numeric"
        isRequired
        maxLength={12}
        validate={(v) => v === value || t.access.pinMismatch}
      />
    </>
  );
}
export function EmailCode({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <CodeInput length={8} label={t.recovery.emailCodeLabel} value={value} onChange={onChange} />
  );
}
export type Factor = { totp: string } | { backupCode: string };
export function FactorField({ value, onChange }: { value: Factor; onChange: (v: Factor) => void }) {
  return 'totp' in value ? (
    <>
      <CodeInput
        length={6}
        label={t.auth.totpLabel}
        value={value.totp}
        onChange={(totp) => onChange({ totp })}
      />
      <Button variant="ghost" onPress={() => onChange({ backupCode: '' })}>
        {t.access.backup}
      </Button>
    </>
  ) : (
    <>
      <TextField
        label={t.access.backupLabel}
        value={value.backupCode}
        onChange={(backupCode) => onChange({ backupCode })}
        isRequired
        autoComplete="off"
      />
      <Button variant="ghost" onPress={() => onChange({ totp: '' })}>
        {t.access.authenticator}
      </Button>
    </>
  );
}
export function useCountdown() {
  const [until, setUntil] = useState(0),
    [now, setNow] = useState(Date.now);
  const active = until > now;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [active]);
  return {
    seconds: Math.max(0, Math.ceil((until - now) / 1000)),
    start: useCallback((ms: number) => {
      const time = Date.now();
      setNow(time);
      setUntil(time + ms);
    }, []),
  };
}
