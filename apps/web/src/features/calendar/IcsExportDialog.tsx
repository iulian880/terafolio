import { useMemo, useState } from 'react';
import {
  expandAppointmentOccurrences,
  IsoDateSchema,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { downloadBlob } from '../../lib/download';
import { buildCalendarIcs, defaultIcsRange, icsFilename } from '../../lib/ics-export';
import {
  selectAppointments,
  selectClients,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtCount, t } from '../../text/ro';
import { Banner, Button, Dialog, TextField, toast } from '../../ui';
import './calendar.css';

export interface IcsExportDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFrom?: string;
  defaultTo?: string;
}

export function IcsExportDialog(props: IcsExportDialogProps) {
  if (!props.isOpen) return null;
  const contentKey = `${props.defaultFrom ?? ''}:${props.defaultTo ?? ''}`;
  return <IcsExportDialogContent key={contentKey} {...props} />;
}

function IcsExportDialogContent({
  isOpen,
  onOpenChange,
  defaultFrom,
  defaultTo,
}: IcsExportDialogProps) {
  const initialRange = useMemo(() => defaultIcsRange(todayIsoDate()), []);
  const [from, setFrom] = useState<string>(() => defaultFrom ?? initialRange.from);
  const [to, setTo] = useState<string>(() => defaultTo ?? initialRange.to);

  const records = useEntities((s) => s.records);

  const fromValid = IsoDateSchema.safeParse(from).success;
  const toValid = IsoDateSchema.safeParse(to).success;
  const rangeOrderValid = fromValid && toValid && from <= to;

  const { eligibleOccurrences, clientsById } = useMemo(() => {
    const map = new Map<string, ClientRecord>();
    for (const client of selectClients({ records })) {
      if (client.deletedHlc === null) {
        map.set(client.id, client);
      }
    }

    if (!rangeOrderValid) {
      return { eligibleOccurrences: [] as ExpandedOccurrence[], clientsById: map };
    }

    const out: ExpandedOccurrence[] = [];
    for (const appt of selectAppointments({ records })) {
      if (!map.has(appt.data.clientId)) continue;
      const expanded = expandAppointmentOccurrences(appt.id, appt.data, from, to);
      for (const occ of expanded) {
        if (occ.status !== 'anulata') {
          out.push(occ);
        }
      }
    }
    return { eligibleOccurrences: out, clientsById: map };
  }, [records, from, to, rangeOrderValid]);

  const count = eligibleOccurrences.length;
  const canDownload = rangeOrderValid && count > 0;

  const handleDownload = () => {
    if (!vault.isUnlocked()) return;
    if (!canDownload) return;
    const ics = buildCalendarIcs(eligibleOccurrences, clientsById);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    downloadBlob(blob, icsFilename(from, to));
    toast(t.calendar.exportIcsSuccess, { tone: 'success' });
    onOpenChange(false);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={t.calendar.exportIcsTitle}
      size="md"
      footer={
        <>
          <Button variant="secondary" onPress={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" isDisabled={!canDownload} onPress={handleDownload}>
            {t.calendar.exportIcsConfirm}
          </Button>
        </>
      }
    >
      <div className="tf-ics-dialog">
        <Banner tone="warning">{t.calendar.exportIcsPrivacyWarning}</Banner>

        <div className="field-pair">
          <TextField
            label={t.financial.dateFrom}
            className="tf-field-mono"
            type="date"
            value={from}
            onChange={setFrom}
            errorMessage={!fromValid ? t.calendar.validation.dateInvalid : undefined}
          />
          <TextField
            label={t.financial.dateTo}
            className="tf-field-mono"
            type="date"
            value={to}
            onChange={setTo}
            errorMessage={!toValid ? t.calendar.validation.dateInvalid : undefined}
          />
        </div>

        {fromValid && toValid && from > to ? (
          <p className="tf-ics-error" role="alert">
            {t.calendar.exportIcsRangeError}
          </p>
        ) : null}

        <div className="tf-ics-summary">
          <span className="tf-ics-summary-label">{t.calendar.exportIcsCountLabel}</span>
          <span className="tf-ics-summary-count">
            {fmtCount(count, 'programare', 'programări')}
          </span>
        </div>

        {rangeOrderValid && count === 0 ? (
          <p className="muted">{t.calendar.exportIcsEmpty}</p>
        ) : null}
      </div>
    </Dialog>
  );
}
