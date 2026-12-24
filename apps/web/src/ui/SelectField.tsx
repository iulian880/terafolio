import { useId } from 'react';

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectFieldProps<T extends string = string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  id?: string;
  description?: string;
  errorMessage?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

export function SelectField<T extends string = string>({
  label,
  value,
  onChange,
  options,
  id,
  description,
  errorMessage,
  disabled = false,
  className,
  placeholder,
}: SelectFieldProps<T>) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const descId = description ? `${selectId}-desc` : undefined;
  const errId = errorMessage ? `${selectId}-err` : undefined;
  const describedBy = [descId, errId].filter(Boolean).join(' ') || undefined;
  const containerClass = className ? `tf-field ${className}` : 'tf-field';

  return (
    <div className={containerClass}>
      <label htmlFor={selectId} className="tf-label">
        {label}
      </label>
      <div className="tf-select-wrap">
        <select
          id={selectId}
          className="tf-select"
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          disabled={disabled}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={describedBy}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 24 24" className="tf-select-arrow" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
      {description ? (
        <p id={descId} className="tf-field-description">
          {description}
        </p>
      ) : null}
      {errorMessage ? (
        <p id={errId} role="alert" className="tf-field-error">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
