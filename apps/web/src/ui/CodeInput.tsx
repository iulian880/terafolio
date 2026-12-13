import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { t } from '../text/ro';

export interface CodeInputProps {
  length: 6 | 8;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (code: string) => void;
  label: string;
  description?: string;
  errorMessage?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  className?: string;
}

function sanitizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function toCells(digits: string, length: number): string[] {
  return Array.from({ length }, (_, i) => digits[i] ?? '');
}

export function CodeInput({
  length,
  value,
  onChange,
  onComplete,
  label,
  description,
  errorMessage,
  disabled = false,
  autoFocus = false,
  id,
  className,
}: CodeInputProps) {
  const autoId = useId();
  const baseId = id ?? autoId;
  const labelId = `${baseId}-label`;
  const descId = description ? `${baseId}-desc` : undefined;
  const errId = errorMessage ? `${baseId}-err` : undefined;
  const describedBy = [descId, errId].filter(Boolean).join(' ') || undefined;

  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const lastCompletedRef = useRef<string | null>(null);

  const normalized = sanitizeDigits(value).slice(0, length);
  // Keep the public value digits-only while remembering gaps during an edit.
  const [cells, setCells] = useState(() => toCells(normalized, length));
  if (cells.length !== length || cells.join('') !== normalized) {
    setCells(toCells(normalized, length));
  }

  useEffect(() => {
    if (normalized.length < length) {
      lastCompletedRef.current = null;
    }
  }, [normalized, length]);

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputsRef.current[0]?.focus();
    }
  }, [autoFocus, disabled]);

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(length - 1, index));
    inputsRef.current[clamped]?.focus();
  };

  const commit = (next: string[]) => {
    const clean = next.join('');
    setCells(next);
    if (clean !== normalized) {
      onChange(clean);
    }
    if (clean.length === length) {
      if (lastCompletedRef.current !== clean) {
        lastCompletedRef.current = clean;
        onComplete?.(clean);
      }
    } else {
      lastCompletedRef.current = null;
    }
  };

  const handleChange = (index: number, e: ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const raw = e.target.value;
    const digits = sanitizeDigits(raw);

    if (raw.length > 0 && digits.length === 0) {
      // Non-digit character typed: ignore completely.
      return;
    }

    if (digits.length === 0) {
      const next = [...cells];
      next[index] = '';
      commit(next);
      return;
    }

    const prevChar = cells[index] ?? '';
    if (digits.length === 2 && prevChar && digits.includes(prevChar)) {
      const idx = digits.indexOf(prevChar);
      const replacement = digits.slice(0, idx) + digits.slice(idx + 1);
      const next = [...cells];
      next[index] = replacement;
      commit(next);
      if (index + 1 < length) {
        focusCell(index + 1);
      }
      return;
    }

    if (digits.length > 1) {
      const distributed = digits.slice(0, length);
      commit(toCells(distributed, length));
      focusCell(Math.min(distributed.length, length - 1));
      return;
    }

    const next = [...cells];
    next[index] = digits;
    commit(next);
    if (index + 1 < length) {
      focusCell(index + 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    e.preventDefault();
    const pasted = sanitizeDigits(e.clipboardData.getData('text')).slice(0, length);
    if (pasted.length === 0) return;
    commit(toCells(pasted, length));
    focusCell(Math.min(pasted.length, length - 1));
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...cells];
      if (next[index]) {
        next[index] = '';
        commit(next);
      } else if (index > 0) {
        next[index - 1] = '';
        commit(next);
        focusCell(index - 1);
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusCell(index - 1);
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusCell(index + 1);
      return;
    }
  };

  const containerClass = className ? `dc-field ${className}` : 'dc-field';

  return (
    <div className={containerClass}>
      <span id={labelId} className="dc-label">
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        className="dc-code-grid"
      >
        {cells.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              inputsRef.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            aria-label={t.codeInput.digitAriaLabel(label, index + 1, length)}
            aria-invalid={errorMessage ? true : undefined}
            aria-describedby={describedBy}
            disabled={disabled}
            value={digit}
            onChange={(e) => handleChange(index, e)}
            onPaste={handlePaste}
            onKeyDown={(e) => handleKeyDown(index, e)}
            className="dc-code-cell"
          />
        ))}
      </div>
      {description ? (
        <p id={descId} className="dc-field-description">
          {description}
        </p>
      ) : null}
      {errorMessage ? (
        <p id={errId} role="alert" className="dc-field-error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
