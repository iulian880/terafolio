import { useEffect, useId, useRef, useState } from 'react';

export interface AutoGrowTextareaProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  description?: string;
  descriptionFirst?: boolean;
  errorMessage?: string;
  rows?: number;
  ruled?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  className?: string;
  ariaLabel?: string;
  onBlur?: () => void;
  autoFocus?: boolean;
  /** Words to point out and bring into view, until the text changes. */
  mark?: { start: number; end: number } | undefined;
}

export function AutoGrowTextarea({
  label,
  value,
  onChange,
  id,
  placeholder,
  description,
  descriptionFirst = false,
  errorMessage,
  rows = 3,
  ruled = false,
  disabled = false,
  readOnly = false,
  maxLength,
  className,
  ariaLabel,
  onBlur,
  autoFocus = false,
  mark: found,
}: AutoGrowTextareaProps) {
  const field = useRef<HTMLDivElement>(null);
  const [edited, setEdited] = useState<object>();
  const mark = found === edited ? undefined : found;
  useEffect(() => {
    if (!mark) return;
    // The field itself is not focused: that would open a keyboard over the words on a phone,
    // and a key still held down after the search would write into them.
    field.current?.focus({ preventScroll: true });
    field.current?.querySelector('mark')?.scrollIntoView?.({ block: 'center' });
  }, [mark]);
  const autoId = useId();
  const inputId = id ?? autoId;
  const descId = description ? `${inputId}-desc` : undefined;
  const errId = errorMessage ? `${inputId}-err` : undefined;
  const describedBy = [descId, errId].filter(Boolean).join(' ') || undefined;

  const hint = description ? (
    <p id={descId} className="tf-field-description">
      {description}
    </p>
  ) : null;
  const containerClass = className ? `tf-field ${className}` : 'tf-field';
  const wrapClass = ruled ? 'tf-autogrow tf-autogrow-ruled' : 'tf-autogrow';

  return (
    <div className={containerClass} ref={field} tabIndex={mark && -1}>
      {label ? (
        <label htmlFor={inputId} className="tf-label">
          {label}
        </label>
      ) : null}
      {descriptionFirst && hint}
      <div className={wrapClass}>
        <div className="tf-autogrow-mirror" aria-hidden="true">
          {mark ? (
            <>
              {value.slice(0, mark.start)}
              <mark>{value.slice(mark.start, mark.end)}</mark>
              {`${value.slice(mark.end)}\n`}
            </>
          ) : (
            `${value}\n`
          )}
        </div>
        <textarea
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          id={inputId}
          className="tf-autogrow-input"
          value={value}
          onChange={(e) => {
            setEdited(found);
            onChange(e.target.value);
          }}
          onBlur={onBlur}
          placeholder={placeholder}
          rows={rows}
          disabled={disabled}
          readOnly={readOnly}
          maxLength={maxLength}
          autoFocus={autoFocus}
          aria-label={ariaLabel}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={describedBy}
        />
      </div>
      {!descriptionFirst && hint}
      {errorMessage ? (
        <p id={errId} role="alert" className="tf-field-error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
