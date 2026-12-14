import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
  inputLabel?: string;
  inputPlaceholder?: string;
  extraAction?: ReactNode;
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
  inputLabel,
  inputPlaceholder,
  extraAction,
  onConfirm,
  pending = false,
}: ConfirmCodeDialogProps) {
  const [typed, setTyped] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const descId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const normalizedExpected = expectedCode.trim().toUpperCase();
  const matches =
    normalizedExpected.length > 0 && typed.trim().toUpperCase() === normalizedExpected;
  const busy = pending || submitting;
  const canConfirm = matches && !busy;

  const handleConfirm = () => {
    if (!canConfirm || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    void Promise.resolve()
      .then(() => onConfirm())
      .catch(() => {
        // Callers handle errors inside onConfirm; prevent unhandled rejection on button press.
      })
      .finally(() => {
        submittingRef.current = false;
        if (mountedRef.current) {
          setSubmitting(false);
        }
      });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleConfirm();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next && busy) return;
        if (!next) setTyped('');
        onOpenChange(next);
      }}
      title={title}
      isDismissable={!busy}
      size="sm"
      footer={
        <>
          <Button variant="secondary" isDisabled={busy} onPress={() => onOpenChange(false)}>
            {cancelLabel ?? t.common.cancel}
          </Button>
          <Button
            variant="danger"
            isDisabled={!canConfirm}
            loading={busy}
            onPress={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form className="dc-confirm-code-body" onSubmit={handleSubmit}>
        <div id={descId} className="dc-confirm-code-desc">
          {description}
        </div>
        {extraAction ? <div className="dc-confirm-code-extra">{extraAction}</div> : null}
        <TextField
          label={inputLabel ?? t.dossier.deleteCodeLabel(normalizedExpected)}
          value={typed}
          onChange={setTyped}
          placeholder={inputPlaceholder ?? t.dossier.deleteCodePlaceholder}
          autoComplete="off"
          isDisabled={busy}
          aria-describedby={descId}
          className="dc-field-mono"
        />
      </form>
    </Dialog>
  );
}
