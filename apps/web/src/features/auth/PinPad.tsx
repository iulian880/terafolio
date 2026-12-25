import { useId } from 'react';
import { t } from '../../text/ro';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const MIN = 4;
const MAX = 12;

/** `digits` is the length of the PIN set on this device, if known. */
export const isWholePin = (value: string, digits?: number) =>
  digits ? value.length === digits : value.length >= MIN;

/**
 * PIN entry as on the approved lock screen: one dot for each digit of the PIN, plus a 3×4 keypad.
 * The real input stays in the form (label, password managers off, physical keyboard), drawn as the
 * dots row.
 */
export function PinPad({
  value,
  onChange,
  digits,
  disabled = false,
  busy = false,
}: {
  value: string;
  onChange: (value: string) => void;
  digits?: number;
  disabled?: boolean;
  busy?: boolean;
}) {
  const id = useId();
  const slots = digits ?? Math.max(MIN, value.length);
  const max = digits ?? MAX;
  const add = (digit: string) => {
    if (value.length < max) onChange(value + digit);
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
            maxLength={max}
            required
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, max))}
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
          disabled={disabled || busy || !isWholePin(value, digits)}
        >
          {t.lock.ok}
        </button>
      </div>
    </div>
  );
}
