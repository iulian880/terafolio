import {
  FieldError,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';

export interface TextFieldProps extends Omit<AriaTextFieldProps, 'className' | 'children'> {
  label: string;
  description?: string;
  errorMessage?: string;
  placeholder?: string;
  className?: string;
}

export function TextField({
  label,
  description,
  errorMessage,
  placeholder,
  isInvalid,
  className,
  ...rest
}: TextFieldProps) {
  const invalid = isInvalid ?? Boolean(errorMessage);
  const classes = className ? `dc-field ${className}` : 'dc-field';

  return (
    <AriaTextField {...rest} isInvalid={invalid} className={classes}>
      <Label className="dc-label">{label}</Label>
      <Input className="dc-input" placeholder={placeholder} />
      {description ? (
        <Text slot="description" className="dc-field-description">
          {description}
        </Text>
      ) : null}
      {errorMessage ? <FieldError className="dc-field-error">{errorMessage}</FieldError> : null}
    </AriaTextField>
  );
}
