import type { ReactNode } from 'react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<AriaButtonProps, 'className' | 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  className?: string;
  children?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  isDisabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const classes = ['dc-btn', `dc-btn-${variant}`, `dc-btn-${size}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <AriaButton
      {...rest}
      isDisabled={isDisabled || loading}
      aria-busy={loading || undefined}
      className={classes}
    >
      {loading ? <Spinner size="sm" decorative /> : null}
      {children}
    </AriaButton>
  );
}
