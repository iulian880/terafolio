import { useState } from 'react';
import {
  Button as AriaButton,
  FieldError,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';
import { t } from '../text/ro';
import { Icon } from './Icons';

export interface PasswordFieldProps extends Omit<
  AriaTextFieldProps,
  'className' | 'children' | 'type'
> {
  label: string;
  description?: string;
  errorMessage?: string;
  placeholder?: string;
  className?: string;
}

export function PasswordField({
  label,
  description,
  errorMessage,
  placeholder,
  autoComplete = 'current-password',
  isInvalid,
  className,
  ...rest
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const invalid = isInvalid ?? Boolean(errorMessage);
  const classes = className ? `dc-field ${className}` : 'dc-field';

  return (
    <AriaTextField
      {...rest}
      type={visible ? 'text' : 'password'}
      autoComplete={autoComplete}
      isInvalid={invalid}
      className={classes}
    >
      <Label className="dc-label">{label}</Label>
      <div className="dc-input-wrap">
        <Input className="dc-input dc-input-with-action" placeholder={placeholder} />
        <AriaButton
          type="button"
          className="dc-password-toggle"
          aria-pressed={visible}
          aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
          onPress={() => setVisible((prev) => !prev)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} className="dc-icon-sm" />
        </AriaButton>
      </div>
      {description ? (
        <Text slot="description" className="dc-field-description">
          {description}
        </Text>
      ) : null}
      {errorMessage ? <FieldError className="dc-field-error">{errorMessage}</FieldError> : null}
    </AriaTextField>
  );
}
