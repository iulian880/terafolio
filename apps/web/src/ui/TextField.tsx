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
  const invalid = isInvalid ?? (errorMessage ? true : undefined);
  const classes = className ? `tf-field ${className}` : 'tf-field';

  return (
    <AriaTextField {...rest} isInvalid={invalid} className={classes}>
      <Label className="tf-label">{label}</Label>
      <Input className="tf-input" placeholder={placeholder} />
      {description ? (
        <Text slot="description" className="tf-field-description">
          {description}
        </Text>
      ) : null}
      <FieldError className="tf-field-error">{errorMessage}</FieldError>
    </AriaTextField>
  );
}
