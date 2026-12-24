import { t } from '../text/ro';

export interface SpinnerProps {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  decorative?: boolean;
  className?: string;
}

export function Spinner({
  label = t.app.loading,
  size = 'md',
  decorative = false,
  className,
}: SpinnerProps) {
  const sizeClass = `tf-spinner-${size}`;
  const cls = className ? `tf-spinner ${className}` : 'tf-spinner';

  return (
    <span
      className={cls}
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        className={`tf-spinner-svg ${sizeClass}`}
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="2.5"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
