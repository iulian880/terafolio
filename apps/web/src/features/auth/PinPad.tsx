import { useId } from 'react';
import { t } from '../../text/ro';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const MAX = 12;

/**
 * PIN entry as on the approved lock screen: dots plus a 3×4 keypad. The real input stays in the
 * form (label, password managers off, physical keyboard), drawn as the dots row.
 */
export function PinPad({
  value,
  onChange,
  disabled = false,
  busy = false,
  canSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  busy?: boolean;
  canSubmit: boolean;
}) {
  const id = useId();
  const slots = Math.max(6, value.length);
  const add = (digit: string) => {
    if (value.length < MAX) onChange(value + digit);
  };
  return (
    <div className="pin-pad">
      <div className="pin-entry">
        <label className="tf-label" htmlFor={id}>
          {t.lock.pinLabel}
        </label>
        <div className="pin-field">
          <input
            id={id}
            className="pin-input"
            type="password"
            inputMode="none"
            autoComplete="off"
            maxLength={MAX}
            required
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, MAX))}
          />
          <span className="pin-dots" aria-hidden="true">
            {Array.from({ length: slots }, (_, i) => (
              <span key={i} className={i < value.length ? 'pin-dot is-filled' : 'pin-dot'} />
            ))}
          </span>
        </div>
        <p className="sr-only" aria-live="polite">
          {t.lock.digits(value.length)}
        </p>
      </div>
      <div className="keypad" role="group" aria-label={t.lock.keypad}>
        {DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            className="key"
            disabled={disabled}
            onClick={() => add(digit)}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          className="key key-text"
          aria-label={t.lock.eraseLabel}
          disabled={disabled || !value}
          onClick={() => onChange(value.slice(0, -1))}
        >
          {t.lock.erase}
        </button>
        <button type="button" className="key" disabled={disabled} onClick={() => add('0')}>
          0
        </button>
        <button
          type="submit"
          className="key key-ok"
          aria-label={t.lock.okLabel}
          aria-busy={busy || undefined}
          disabled={disabled || busy || !canSubmit}
        >
          {t.lock.ok}
        </button>
      </div>
    </div>
  );
}
