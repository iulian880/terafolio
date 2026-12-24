import { useNamesHidden } from '../../shell/discretion';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CLIENT_DEFAULTS,
  CLIENT_FREQUENCIES,
  CLIENT_STATUSES,
  IsoDateSchema,
  type ClientFrequency,
  type ClientStatus,
} from '@terafolio/shared';
import { isClientCodeTaken, selectProfile, useEntities } from '../../local/entities';
import { createClientRecord, DuplicateClientCodeError, todayIsoDate } from '../../local/numbering';
import { t } from '../../text/ro';
import {
  AutoGrowTextarea,
  Banner,
  Button,
  Icon,
  SelectField,
  Sheet,
  TextField,
  toast,
  type SelectOption,
} from '../../ui';

export interface NewClientSheetProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreated?: (clientId: string) => void;
}

const STATUS_OPTIONS: readonly SelectOption<ClientStatus>[] = CLIENT_STATUSES.map((value) => ({
  value,
  label: t.library.status[value],
}));

const FREQUENCY_OPTIONS: readonly SelectOption<ClientFrequency>[] = CLIENT_FREQUENCIES.map(
  (value) => ({
    value,
    label: t.library.frequency[value],
  }),
);

interface FormErrors {
  code?: string;
  age?: string;
  startDate?: string;
  fee?: string;
}

export function NewClientSheet(props: NewClientSheetProps) {
  if (!props.isOpen) return null;
  return <NewClientSheetContent {...props} />;
}

function NewClientSheetContent({ isOpen, onOpenChange, onCreated }: NewClientSheetProps) {
  const hidden = useNamesHidden();
  const [code, setCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [status, setStatus] = useState<ClientStatus>('activ');
  const [age, setAge] = useState('');
  const [startDate, setStartDate] = useState(() => todayIsoDate());
  const [fee, setFee] = useState(() => {
    const { defaultFee } = selectProfile(useEntities.getState());
    return defaultFee > 0 ? String(defaultFee) : '';
  });
  const [frequency, setFrequency] = useState<ClientFrequency>('saptamanal');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleOpenChange = (next: boolean) => {
    if (!next && submittingRef.current) return;
    onOpenChange(next);
  };

  const handleCreate = async () => {
    if (submittingRef.current) return;

    const nextErrors: FormErrors = {};
    const normalizedCode = code.trim().toUpperCase();

    if (normalizedCode.length < 1 || normalizedCode.length > 4) {
      nextErrors.code = t.library.codeInvalidError;
    } else if (isClientCodeTaken(useEntities.getState(), normalizedCode)) {
      nextErrors.code = t.library.codeDuplicateError;
    }

    let parsedAge: number | null = null;
    const trimmedAge = age.trim();
    if (trimmedAge !== '') {
      if (!/^\d+$/.test(trimmedAge)) {
        nextErrors.age = t.library.ageRangeError;
      } else {
        const num = Number(trimmedAge);
        if (num < 1 || num > 120) {
          nextErrors.age = t.library.ageRangeError;
        } else {
          parsedAge = num;
        }
      }
    }

    const trimmedStartDate = startDate.trim();
    if (!IsoDateSchema.safeParse(trimmedStartDate).success) {
      nextErrors.startDate = t.library.startDateInvalidError;
    }

    const trimmedFee = fee.trim();
    let parsedFee = 0;
    if (!/^\d*$/.test(trimmedFee)) {
      nextErrors.fee = t.library.feeRangeError;
    } else {
      const num = Number(trimmedFee);
      if (num < 0 || num > 100000) {
        nextErrors.fee = t.library.feeRangeError;
      } else {
        parsedFee = num;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setSubmitError(null);
      return;
    }

    setErrors({});
    setSubmitError(null);
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const id = await createClientRecord({
        ...CLIENT_DEFAULTS,
        code: normalizedCode,
        displayName: displayName.trim(),
        status,
        age: parsedAge,
        startDate: trimmedStartDate,
        fee: parsedFee,
        frequency,
        reason: reason.trim(),
        notes: notes.trim(),
      });

      toast(t.library.createdToast, { tone: 'success' });
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
      onOpenChange(false);
      onCreated?.(id);
    } catch (error) {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
        if (error instanceof DuplicateClientCodeError) {
          setErrors({ code: t.library.codeDuplicateError });
        } else {
          setSubmitError(t.library.createError);
        }
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleCreate();
  };

  return (
    <Sheet
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      title={t.library.newClientTitle}
      isDismissable={!submitting}
      footer={
        <>
          <Button
            variant="secondary"
            isDisabled={submitting}
            onPress={() => handleOpenChange(false)}
          >
            {t.common.cancel}
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onPress={() => {
              void handleCreate();
            }}
          >
            {t.library.createSubmit}
          </Button>
        </>
      }
    >
      <form className="tf-new-client-form" onSubmit={handleSubmit} noValidate>
        {submitError ? <Banner tone="danger">{submitError}</Banner> : null}
        {!hidden && (
          <TextField
            label={t.dossier.fields.displayName}
            value={displayName}
            onChange={setDisplayName}
            autoComplete="off"
            maxLength={100}
            isDisabled={submitting}
            placeholder={t.common.optional}
          />
        )}

        <div className="field-pair">
          <TextField
            label={t.dossier.fields.code}
            className="tf-field-mono"
            value={code}
            onChange={(value) => {
              setCode(value.toUpperCase());
              if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
            }}
            maxLength={4}
            autoComplete="off"
            isRequired
            isDisabled={submitting}
            description={t.dossier.fields.codeHint}
            errorMessage={errors.code}
          />
          <SelectField
            label={t.dossier.fields.status}
            value={status}
            onChange={setStatus}
            options={STATUS_OPTIONS}
            disabled={submitting}
          />
        </div>

        <div className="field-pair">
          <TextField
            label={t.dossier.fields.age}
            className="tf-field-mono"
            inputMode="numeric"
            value={age}
            onChange={(value) => {
              setAge(value);
              if (errors.age) setErrors((prev) => ({ ...prev, age: undefined }));
            }}
            placeholder={t.common.optional}
            isDisabled={submitting}
            errorMessage={errors.age}
          />
          <TextField
            label={t.dossier.fields.startDate}
            className="tf-field-mono"
            type="date"
            value={startDate}
            onChange={(value) => {
              setStartDate(value);
              if (errors.startDate) setErrors((prev) => ({ ...prev, startDate: undefined }));
            }}
            isDisabled={submitting}
            errorMessage={errors.startDate}
          />
        </div>

        <div className="field-pair">
          <TextField
            label={t.dossier.fields.fee}
            className="tf-field-mono"
            inputMode="numeric"
            value={fee}
            onChange={(value) => {
              setFee(value);
              if (errors.fee) setErrors((prev) => ({ ...prev, fee: undefined }));
            }}
            placeholder={t.common.optional}
            isDisabled={submitting}
            errorMessage={errors.fee}
          />
          <SelectField
            label={t.dossier.fields.frequency}
            value={frequency}
            onChange={setFrequency}
            options={FREQUENCY_OPTIONS}
            disabled={submitting}
          />
        </div>

        <details className="disclosure">
          <summary>
            Motivul prezentării și observații
            <Icon name="chevronRight" />
          </summary>
          <div className="stack">
            <AutoGrowTextarea
              label={t.dossier.fields.reason}
              value={reason}
              onChange={setReason}
              rows={2}
              maxLength={2000}
              disabled={submitting}
            />

            <AutoGrowTextarea
              label={t.dossier.fields.notes}
              value={notes}
              onChange={setNotes}
              rows={2}
              maxLength={20000}
              disabled={submitting}
            />
          </div>
        </details>
      </form>
    </Sheet>
  );
}
