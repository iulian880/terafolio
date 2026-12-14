import { useId, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import {
  DEFAULT_SUPERVISION_COUNT,
  pickSupervisionSessions,
  SUPERVISION_COUNTS,
  supervisionExportBlock,
  supervisionPdfFilename,
  type SupervisionCount,
} from '../../lib/supervision';
import {
  selectClient,
  selectScalesForClient,
  selectSessionsForClient,
  useEntities,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Banner, Button, Dialog, toast } from '../../ui';

const s = t.supervision;

export function SupervisionSummaryDialog({
  clientId,
  isOpen,
  onOpenChange,
}: {
  clientId: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useEntities((state) => selectClient(state, clientId));
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));
  const scales = useEntities(useShallow((state) => selectScalesForClient(state, clientId)));
  const [count, setCount] = useState<SupervisionCount>(DEFAULT_SUPERVISION_COUNT);
  const [includePlan, setIncludePlan] = useState(true);
  const [includeScales, setIncludeScales] = useState(true);
  const [anonymityChecked, setAnonymityChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = useId();

  const picked = useMemo(() => pickSupervisionSessions(sessions, count), [sessions, count]);
  const orderedScales = useMemo(
    () => [...scales].sort((a, b) => a.data.date.localeCompare(b.data.date)),
    [scales],
  );
  if (!client) return null;
  const block = supervisionExportBlock(client.data, picked);
  const blockText =
    block === 'client_provisional'
      ? s.provisionalBlocked
      : block === 'protocol_provisional'
        ? s.protocolProvisionalBlocked
        : block === 'no_sessions'
          ? s.noSessions
          : null;

  async function generate() {
    if (!client || block || busy || !anonymityChecked) return;
    const epoch = vault.epoch;
    const live = () => vault.isUnlocked() && vault.epoch === epoch;
    setBusy(true);
    try {
      const { buildSupervisionPdf } = await import('../../pdf/supervision-pdf');
      if (!live()) return;
      const blob = await buildSupervisionPdf({
        client: client.data,
        sessions: picked.map((r) => r.data),
        scales: includeScales ? orderedScales.map((r) => r.data) : [],
        includePlan,
        includeScales,
      });
      if (!live()) return;
      await shareOrDownloadPdf(
        blob,
        supervisionPdfFilename(client.data.number, client.data.code),
        s.pdfHeading,
        live,
      );
      if (!live()) return;
      toast(s.pdfSuccess, { tone: 'success' });
      onOpenChange(false);
    } catch {
      if (live()) toast(s.pdfError, { tone: 'danger' });
    } finally {
      if (live()) setBusy(false);
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title={s.pdfTitle}
      footer={
        <>
          <Button variant="secondary" onPress={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button
            variant="primary"
            isDisabled={!!block || busy || !anonymityChecked}
            onPress={() => void generate()}
          >
            {busy ? s.pdfGenerating : s.pdfGenerate}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">{s.pdfDescription}</p>
        <fieldset>
          <legend>{s.countLabel}</legend>
          <div className="choices">
            {SUPERVISION_COUNTS.map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={name}
                  checked={count === value}
                  onChange={() => setCount(value)}
                />
                {value === 'all' ? s.countAll : value}
              </label>
            ))}
          </div>
          <p className="muted">{s.priorityHint}</p>
        </fieldset>
        <div className="choices">
          <label>
            <input
              type="checkbox"
              checked={includePlan}
              onChange={(e) => setIncludePlan(e.target.checked)}
            />
            {s.pdfIncludePlan}
          </label>
          <label>
            <input
              type="checkbox"
              checked={includeScales}
              onChange={(e) => setIncludeScales(e.target.checked)}
            />
            {s.pdfIncludeScales}
          </label>
        </div>
        {/* Free text is exported verbatim, so the therapist confirms it carries no identifiers. */}
        <label className="check">
          <input
            type="checkbox"
            checked={anonymityChecked}
            onChange={(e) => setAnonymityChecked(e.target.checked)}
          />
          {s.anonymityConfirm}
        </label>
        <p aria-live="polite">{s.preview(picked.length, includeScales ? scales.length : 0)}</p>
        {blockText && <Banner tone="warning">{blockText}</Banner>}
      </div>
    </Dialog>
  );
}
