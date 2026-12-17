import { useId } from 'react';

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
}: AutoGrowTextareaProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const descId = description ? `${inputId}-desc` : undefined;
  const errId = errorMessage ? `${inputId}-err` : undefined;
  const describedBy = [descId, errId].filter(Boolean).join(' ') || undefined;

  const hint = description ? (
    <p id={descId} className="dc-field-description">
      {description}
    </p>
  ) : null;
  const containerClass = className ? `dc-field ${className}` : 'dc-field';
  const wrapClass = ruled ? 'dc-autogrow dc-autogrow-ruled' : 'dc-autogrow';

  return (
    <div className={containerClass}>
      {label ? (
        <label htmlFor={inputId} className="dc-label">
          {label}
        </label>
      ) : null}
      {descriptionFirst && hint}
      <div className={wrapClass}>
        <div className="dc-autogrow-mirror" aria-hidden="true">
          {`${value}\n`}
        </div>
        <textarea
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          id={inputId}
          className="dc-autogrow-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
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
        <p id={errId} role="alert" className="dc-field-error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
