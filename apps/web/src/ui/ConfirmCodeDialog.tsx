import { useState, type FormEvent, type ReactNode } from 'react';
import { t } from '../text/ro';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { TextField } from './TextField';

export interface ConfirmCodeDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  description: ReactNode;
  expectedCode: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  pending?: boolean;
}

export function ConfirmCodeDialog(props: ConfirmCodeDialogProps) {
  if (!props.isOpen) return null;
  return <ConfirmCodeDialogContent {...props} />;
}

function ConfirmCodeDialogContent({
  isOpen,
  onOpenChange,
  title,
  description,
  expectedCode,
  confirmLabel,
  cancelLabel,
  onConfirm,
  pending = false,
}: ConfirmCodeDialogProps) {
  const [typed, setTyped] = useState('');
  const normalizedExpected = expectedCode.trim().toUpperCase();
  const matches =
    normalizedExpected.length > 0 && typed.trim().toUpperCase() === normalizedExpected;
  const canConfirm = matches && !pending;

  const handleConfirm = () => {
    if (!canConfirm) return;
    void onConfirm();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleConfirm();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next) setTyped('');
        onOpenChange(next);
      }}
      title={title}
      isDismissable={!pending}
      size="sm"
      footer={
        <>
          <Button variant="secondary" isDisabled={pending} onPress={() => onOpenChange(false)}>
            {cancelLabel ?? t.common.cancel}
          </Button>
          <Button
            variant="danger"
            isDisabled={!canConfirm}
            loading={pending}
            onPress={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form className="dc-confirm-code-body" onSubmit={handleSubmit}>
        <div className="dc-confirm-code-desc">{description}</div>
        <TextField
          label={t.dossier.deleteCodeLabel(normalizedExpected)}
          value={typed}
          onChange={setTyped}
          placeholder={t.dossier.deleteCodePlaceholder}
          autoComplete="off"
          isDisabled={pending}
          className="dc-field-mono"
        />
      </form>
    </Dialog>
  );
}
