import { useNamesHidden } from '../../shell/discretion';
import { useState } from 'react';
import {
  CLIENT_FREQUENCIES,
  CLIENT_STATUSES,
  ClientDataSchema,
  type ClientData,
  type ClientStatus,
} from '@terafolio/shared';
import { useFound } from '../../lib/found';
import { isClientCodeTaken, useEntities, type ClientRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { AutoGrowTextarea, SelectField, TextField } from '../../ui';
import { NoteHistory } from './NoteHistory';

const fields = t.dossier.fields;
const statuses = CLIENT_STATUSES.map((value) => ({ value, label: t.library.status[value] }));
const frequencies = CLIENT_FREQUENCIES.map((value) => ({
  value,
  label: t.library.frequency[value],
}));
const schema = ClientDataSchema.shape;

export function GeneralTab({
  client,
  save,
}: {
  client: ClientRecord;
  save: (patch: Partial<ClientData>) => void;
}) {
  const hidden = useNamesHidden();
  const { mark } = useFound();
  const { data } = client;
  // put updates the live record immediately. The save queue debounces encryption by 400 ms.
  // Only invalid edits need local state, so unrelated sync changes stay visible.
  const [invalidCode, setInvalidCode] = useState<string>();
  const [invalidStatus, setInvalidStatus] = useState<ClientStatus>();
  const [invalidAge, setInvalidAge] = useState<string>();
  const [invalidFee, setInvalidFee] = useState<string>();
  const [invalidDate, setInvalidDate] = useState<string>();
  const code = invalidCode ?? data.code;
  const status = invalidStatus ?? data.status;
  function updateIdentity(nextCode: string, nextStatus: ClientStatus) {
    const parsed = schema.code.safeParse(nextCode);
    if (
      !parsed.success ||
      (nextStatus !== 'incheiat' &&
        isClientCodeTaken(useEntities.getState(), parsed.data, client.id))
    ) {
      setInvalidCode(nextCode !== data.code ? nextCode : undefined);
      setInvalidStatus(nextStatus !== data.status ? nextStatus : undefined);
      return;
    }
    setInvalidCode(undefined);
    setInvalidStatus(undefined);
    save({ code: parsed.data, status: nextStatus });
  }
  const codeError =
    invalidCode === undefined && invalidStatus === undefined
      ? undefined
      : schema.code.safeParse(code).success
        ? t.library.codeDuplicateError
        : t.library.codeInvalidError;
  return (
    <div className="tf-dossier-form">
      {!hidden && (
        <TextField
          label={fields.displayName}
          value={data.displayName ?? ''}
          onChange={(displayName) => save({ displayName })}
          autoComplete="off"
          maxLength={100}
          placeholder={t.common.optional}
        />
      )}
      <div className="tf-dossier-fields">
        <TextField
          className="tf-field-mono"
          label={fields.code}
          value={code}
          onChange={(value) => updateIdentity(value.trim().toUpperCase(), status)}
          autoComplete="off"
          maxLength={4}
          errorMessage={codeError}
        />
        <SelectField
          label={fields.status}
          options={statuses}
          value={status}
          onChange={(value) => updateIdentity(code, value)}
        />
        <TextField
          className="tf-field-mono"
          inputMode="numeric"
          label={fields.age}
          value={invalidAge ?? String(data.age ?? '')}
          placeholder={t.common.optional}
          onChange={(value) => {
            const age = value === '' ? null : Number(value);
            if (!/^\d*$/.test(value) || !schema.age.safeParse(age).success) {
              setInvalidAge(value);
              return;
            }
            setInvalidAge(undefined);
            save({ age });
          }}
          errorMessage={invalidAge !== undefined ? t.library.ageRangeError : undefined}
        />
        <TextField
          className="tf-field-mono"
          label={fields.startDate}
          type="date"
          value={invalidDate ?? data.startDate}
          onChange={(startDate) => {
            if (!schema.startDate.safeParse(startDate).success) {
              setInvalidDate(startDate);
              return;
            }
            setInvalidDate(undefined);
            save({ startDate });
          }}
          errorMessage={invalidDate !== undefined ? t.library.startDateInvalidError : undefined}
        />
        <TextField
          className="tf-field-mono"
          label={fields.fee}
          inputMode="numeric"
          placeholder={t.financial.feeUnset}
          value={invalidFee ?? (data.fee > 0 ? String(data.fee) : '')}
          onChange={(value) => {
            const fee = Number(value);
            if (!/^\d*$/.test(value) || !schema.fee.safeParse(fee).success) {
              setInvalidFee(value);
              return;
            }
            setInvalidFee(undefined);
            save({ fee });
          }}
          errorMessage={invalidFee !== undefined ? t.library.feeRangeError : undefined}
        />
        <SelectField
          label={fields.frequency}
          options={frequencies}
          value={data.frequency}
          onChange={(frequency) => save({ frequency })}
        />
      </div>
      <label className="check folder-waiting">
        <input
          type="checkbox"
          checked={!!data.waiting}
          onChange={(event) => save({ waiting: event.target.checked })}
        />
        Pe lista de așteptare
      </label>
      <AutoGrowTextarea
        label={fields.reason}
        value={data.reason}
        onChange={(reason) => save({ reason })}
        mark={mark('reason', data.reason)}
        maxLength={2000}
      />
      <AutoGrowTextarea
        label={fields.notes}
        value={data.notes}
        onChange={(notes) => save({ notes })}
        maxLength={20000}
      />
      <NoteHistory data={data} save={save} />
    </div>
  );
}
