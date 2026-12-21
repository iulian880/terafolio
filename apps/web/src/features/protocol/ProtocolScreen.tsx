import { SessionStudio } from './SessionStudio';
import {
  formatProtocolNumber,
  protocolPdfFilename,
  IsoDateSchema,
  uuid7,
  type PaymentMethod,
  type PaymentStatus,
  type SessionData,
} from '@dc/shared';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { selectClient, selectProfile, selectSession, useEntities } from '../../local/entities';
import {
  canExportProtocol,
  closeOrDiscardSession,
  finalizeAndOpenNext,
} from '../../local/numbering';
import { loadPracticeLogo } from '../../local/logo';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { fmtDate, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon, SelectField, toast } from '../../ui';
import { ConflictBanner } from '../conflicts/ConflictBanner';
import { usePracticeLogoUrl } from '../settings/PracticeLogoField';
import { SaveBadge } from '../settings/SettingsStatus';
import { RevisionsSheet } from './RevisionsSheet';
import { accpiAnswers, formLabels } from './accpi';
import accpiHeader from '../../pdf/accpi/antet.jpg';
import './protocol.css';

const p = t.protocol;
const f = t.financial;
const PAYMENT_STATUSES: readonly { value: PaymentStatus; label: string }[] = [
  { value: 'platita', label: f.status.platita },
  { value: 'neplatita', label: f.status.neplatita },
  { value: 'pro_bono', label: f.status.pro_bono },
];
const PAYMENT_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: f.methods.cash },
  { value: 'card', label: f.methods.card },
  { value: 'transfer', label: f.methods.transfer },
];
function capture(data: SessionData) {
  const { date, q1, q2, q3, q4, q5 } = data;
  return { date, q1, q2, q3, q4, q5, ...formLabels(data) };
}
function nowMs() {
  return Date.now();
}
export function ProtocolScreen() {
  const { sessionId = '' } = useParams();
  return <Protocol key={sessionId + '-' + vault.epoch} sessionId={sessionId} />;
}
function Protocol({ sessionId }: { sessionId: string }) {
  const template = useEntities((s) => selectProfile(s).protocolTemplate);
  const session = useEntities((state) => selectSession(state, sessionId));
  const client = useEntities((state) => session && selectClient(state, session.data.clientId));
  const navigate = useNavigate();
  const [focusMode, setFocusMode] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [headerOpen, setHeaderOpen] = useState(false);
  const [exporting, setExporting] = useState<'print' | 'editable' | null>(null);
  const [editing, setEditing] = useState<keyof ReturnType<typeof formLabels> | null>(null);
  const hintId = useId();
  const logoUrl = usePracticeLogoUrl();
  const canExport = session && canExportProtocol(session.data, client?.data);
  const blocked = !canExport?.ok;
  useLayoutEffect(() => {
    if (!blocked) return;
    const preventPrint = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p')
        event.preventDefault();
    };
    window.addEventListener('keydown', preventPrint);
    return () => window.removeEventListener('keydown', preventPrint);
  }, [blocked]);
  const [retryNext, setRetryNext] = useState(false);
  const amountInputId = useId();
  const pending = useRef(false);
  const mounted = useRef(false);
  const revisionRecordedRef = useRef(false);
  const epoch = vault.epoch;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!focusMode) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.repeat &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')
      )
        setFocusMode(false);
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [focusMode]);
  const current = () => mounted.current && vault.isUnlocked() && epoch === vault.epoch;
  if (!session)
    return (
      <WorkspaceShell>
        <section className="dc-page-card">
          {!busy && (
            <>
              <h1>{p.notFound}</h1>
              <Link to="/biblioteca">{t.dossier.backToLibrary}</Link>
            </>
          )}
        </section>
      </WorkspaceShell>
    );
  const { data } = session;
  const labels = formLabels(data);
  const dossier = '/biblioteca/' + data.clientId;
  async function exportPdf(mode: 'print' | 'editable') {
    if (blocked || !current() || pending.current || exporting) return;
    setExporting(mode);
    const available = () => {
      const state = useEntities.getState();
      const live = selectSession(state, sessionId);
      return (
        current() &&
        !!live &&
        canExportProtocol(live.data, selectClient(state, live.data.clientId)?.data).ok
      );
    };
    try {
      let blob: Blob;
      let overflow = false;
      if (mode === 'editable') {
        const { buildEditableProtocol } = await import('../../pdf/interactive-protocol');
        if (!available()) return;
        ({ blob, overflow } = await buildEditableProtocol(data, client?.data));
      } else {
        const [{ buildProtocolPdf }, logo] = await Promise.all([
          import('../../pdf/protocol-pdf'),
          loadPracticeLogo(),
        ]);
        if (!available()) return;
        blob = await buildProtocolPdf({
          session: data,
          client: client?.data,
          practiceName: selectProfile(useEntities.getState()).practiceName,
          logo,
        });
      }
      if (!available()) return;
      const filename = protocolPdfFilename(
        data.protocolNo,
        client?.data.code ?? '',
        data.sessionNo,
      );
      await shareOrDownloadPdf(
        blob,
        mode === 'editable' ? filename.replace(/\.pdf$/, '-editabil.pdf') : filename,
        t.pdf.shareTitle(formatProtocolNumber(data.protocolNo)),
        available,
      );
      if (overflow && available()) toast(t.pdf.overflow, { durationMs: 9000 });
    } catch {
      if (current()) toast(t.pdf.exportError, { tone: 'danger' });
    } finally {
      if (current()) setExporting(null);
    }
  }

  function beforeMutate() {
    const store = useEntities.getState();
    const live = selectSession(store, sessionId);
    if (!current() || pending.current || !live) return false;
    if (live.data.status === 'finalizata' && !revisionRecordedRef.current) {
      const now = nowMs();
      store.appendRevision(
        sessionId,
        {
          id: uuid7(),
          savedAt: now,
          deviceId: vault.deviceId,
          ...capture(live.data),
        },
        now,
      );
      revisionRecordedRef.current = true;
    }
    return true;
  }
  function save(field: keyof ReturnType<typeof capture> | 'therapistName', value: string) {
    const store = useEntities.getState();
    const live = selectSession(store, sessionId);
    if (!current() || pending.current || !live || live.data[field] === value) return;
    if (field === 'date' && !IsoDateSchema.safeParse(value).success) return;
    if (field !== 'therapistName' && !beforeMutate()) return;
    store.put('session', sessionId, {
      [field]: value,
      ...(field === 'date' || field === 'therapistName' || field in labels
        ? { headerEdited: true }
        : {}),
      ...(live.data.status === 'finalizata' && field !== 'therapistName'
        ? { editedAfterFinalizeAt: nowMs() }
        : {}),
    });
  }
  function labelInput(field: keyof typeof labels, label: string) {
    return (
      <>
        <span className="dc-print-only" aria-hidden="true" data-value={labels[field]} />
        <input
          aria-label={label}
          aria-describedby={hintId}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          value={editing === field ? (data[field] ?? labels[field]) : labels[field]}
          maxLength={field === 'formClientId' ? 32 : 18}
          onFocus={(event) => {
            setEditing(field);
            event.currentTarget.select();
          }}
          onBlur={() => setEditing(null)}
          onChange={(event) => save(field, event.target.value)}
        />
      </>
    );
  }
  function savePayment(
    patch: Partial<Pick<SessionData, 'paymentStatus' | 'paymentMethod' | 'paymentAmount'>>,
  ) {
    const store = useEntities.getState();
    const live = selectSession(store, sessionId);
    if (!current() || pending.current || !live) return;
    store.put('session', sessionId, patch);
  }
  /** Organizational flag: like payment, it never records a clinical revision. */
  function toggleSupervision() {
    const store = useEntities.getState();
    const live = selectSession(store, sessionId);
    if (!current() || pending.current || !live) return;
    store.put('session', sessionId, { supervision: !live.data.supervision });
  }
  function handlePaymentStatusChange(nextStatus: PaymentStatus) {
    const live = selectSession(useEntities.getState(), sessionId);
    if (!live) return;
    if (nextStatus === 'platita') {
      savePayment({
        paymentStatus: 'platita',
        paymentMethod: live.data.paymentMethod ?? 'cash',
      });
    } else {
      savePayment({
        paymentStatus: nextStatus,
        paymentMethod: null,
      });
    }
  }
  function handlePaymentAmountChange(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      savePayment({ paymentAmount: 0 });
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(100000, Math.max(0, parsed));
    savePayment({ paymentAmount: clamped });
  }
  async function finish(next: boolean) {
    const live = selectSession(useEntities.getState(), sessionId);
    if (
      !current() ||
      pending.current ||
      !live ||
      (next && live.data.status !== 'in_lucru' && !retryNext)
    )
      return;
    pending.current = true;
    setBusy(true);
    try {
      if (next) {
        setRetryNext(false);
        const id = await finalizeAndOpenNext(sessionId, undefined, current);
        if (current()) void navigate('/protocoale/' + id);
      } else {
        const result = await closeOrDiscardSession(sessionId);
        if (!current()) return;
        toast(result === 'discarded' ? p.discardedToast : p.savedToast, { tone: 'success' });
        void navigate(dossier);
      }
    } catch {
      if (!current()) return;
      const failedNext =
        next && selectSession(useEntities.getState(), sessionId)?.data.status === 'finalizata';
      if (failedNext) setRetryNext(true);
      toast(
        saveQueue.has(sessionId)
          ? 'Salvarea este în așteptare. Nu închide aplicația.'
          : failedNext
            ? 'Ședința a fost finalizată, dar următoarea ședință nu a putut fi deschisă.'
            : 'Operația nu a putut fi finalizată. Verifică dosarul.',
        { tone: 'warning' },
      );
      if (!selectSession(useEntities.getState(), sessionId)) void navigate(dossier);
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  return (
    <WorkspaceShell focusMode={focusMode} onToggleFocus={() => setFocusMode((value) => !value)}>
      {client && (
        <SessionStudio
          id={sessionId}
          data={data}
          client={client}
          busy={busy}
          focus={focusMode}
          end={checkout}
          setEnd={setCheckout}
        />
      )}
      <div className="dc-protocol-toolbar">
        <div className="dc-protocol-context">
          <Link to={dossier}>{p.backToDossier}</Link>
          <SaveBadge />
          <button
            type="button"
            className="dc-btn dc-btn-secondary dc-btn-sm"
            aria-pressed={focusMode}
            onClick={() => setFocusMode((value) => !value)}
          >
            <Icon name={focusMode ? 'minimize' : 'maximize'} />
            {focusMode ? p.focusExit : p.focusEnter}
          </button>
          {!focusMode && (
            <Button
              size="sm"
              className="dc-protocol-supervision"
              aria-label={
                data.supervision ? t.supervision.unmarkSession : t.supervision.markSession
              }
              aria-pressed={data.supervision}
              isDisabled={busy}
              onPress={() => toggleSupervision()}
            >
              <Icon name="flag" />
              <span>{t.supervision.dossierBadge}</span>
            </Button>
          )}
          {data.revisions.length > 0 && (
            <Button size="sm" onPress={() => setHistoryOpen(true)}>
              {t.revisions.button(data.revisions.length)}
            </Button>
          )}
          {!focusMode &&
            data.status === 'in_lucru' &&
            template &&
            accpiAnswers.some(({ field }) => template[field].trim() && !data[field].trim()) && (
              <Button
                size="sm"
                isDisabled={busy}
                onPress={() => {
                  const live = selectSession(useEntities.getState(), sessionId);
                  if (!live || live.data.status !== 'in_lucru' || !beforeMutate()) return;
                  const patch: Partial<SessionData> = {};
                  for (const { field } of accpiAnswers)
                    if (template[field].trim() && !live.data[field].trim())
                      patch[field] = template[field];
                  if (Object.keys(patch).length)
                    useEntities.getState().put('session', sessionId, patch);
                }}
              >
                Aplică șablonul
              </Button>
            )}
        </div>
        {canExport && !canExport.ok && (
          <p>
            {canExport.reason === 'protocol_provisional'
              ? p.provisionalExportBlocked
              : p.provisionalClientBlocked}
          </p>
        )}
      </div>
      <ConflictBanner record={session} beforeMutate={beforeMutate} />
      <article
        className="dc-accpi-sheet"
        data-print-blocked={blocked}
        data-header={headerOpen ? 'open' : 'closed'}
      >
        {/* Phones start at the first question. Paper and PDF always carry the whole header. */}
        <button
          type="button"
          className="dc-accpi-toggle"
          aria-expanded={headerOpen}
          onClick={() => setHeaderOpen(!headerOpen)}
        >
          <span>
            <strong>{labels.protocolLabel}</strong> {fmtDate(data.date)} · Ședința{' '}
            {labels.sessionLabel}
          </span>
          <span>
            Antet <Icon name="chevronRight" className="dc-icon-sm" />
          </span>
        </button>
        <header className="dc-accpi-header">
          {logoUrl ? (
            <img className="dc-accpi-logo" src={logoUrl} alt={t.profile.logoTitle} />
          ) : (
            <img
              className="dc-accpi-banner"
              src={accpiHeader}
              alt="ACCPI"
              width="1600"
              height="313"
            />
          )}
          <h1>{p.title}</h1>
          <label className="dc-accpi-number">
            <span>{p.numberBoxLabel}</span>
            {labelInput('protocolLabel', p.numberLabel)}
          </label>
          <em>{p.documentSubtitle(data.durationMin)}</em>
          <span id={hintId} className="sr-only">
            {p.headerHint}
          </span>
        </header>
        {data.editedAfterFinalizeAt !== null && (
          <p className="dc-accpi-edited">
            {p.editedAfterFinalizeAt(fmtDate(data.editedAfterFinalizeAt))}
          </p>
        )}
        <div className="dc-accpi-meta">
          <label>
            {p.meta.date}
            <span className="dc-print-only" aria-hidden="true" data-value={fmtDate(data.date)} />
            <input
              type="date"
              disabled={busy}
              value={data.date}
              onChange={(event) => save('date', event.target.value)}
            />
          </label>
          <label>
            {p.meta.therapist}
            <span className="dc-print-only" aria-hidden="true" data-value={data.therapistName} />
            <input
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              value={data.therapistName}
              maxLength={120}
              onChange={(event) => save('therapistName', event.target.value)}
            />
          </label>
          <label>
            {p.meta.clientId}
            {labelInput('formClientId', p.meta.clientId)}
          </label>
          <label>
            {p.meta.sessionNo}
            {labelInput('sessionLabel', p.meta.sessionNo)}
          </label>
        </div>
        {accpiAnswers.map(({ field, rows }, i) => (
          <AutoGrowTextarea
            key={field}
            label={p.questions[field]}
            description={p.guidance[field]}
            descriptionFirst
            rows={rows}
            className={'dc-accpi-box dc-accpi-box-' + (i + 1)}
            value={data[field]}
            onChange={(value) => save(field, value)}
            disabled={busy}
            ruled
            maxLength={20000}
          />
        ))}
        {data.editedAfterFinalizeAt !== null && (
          <footer className="dc-print-only">
            {p.editedAfterFinalizeFooter(fmtDate(data.editedAfterFinalizeAt))}
          </footer>
        )}
      </article>
      {!focusMode && (
        <section
          className="dc-protocol-payment"
          data-payment-status={data.paymentStatus}
          aria-label={f.fields.status}
        >
          <div className="dc-protocol-payment-group">
            <span className="dc-label">{f.fields.status}</span>
            <div className="dc-payment-status-pills" role="group" aria-label={f.fields.status}>
              {PAYMENT_STATUSES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="dc-payment-pill"
                  data-status={opt.value}
                  aria-pressed={data.paymentStatus === opt.value}
                  disabled={busy}
                  onClick={() => handlePaymentStatusChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          {data.paymentStatus === 'platita' && (
            <SelectField
              label={f.fields.method}
              value={(data.paymentMethod ?? '') as PaymentMethod}
              onChange={(value) => savePayment({ paymentMethod: value })}
              options={PAYMENT_METHODS}
              placeholder={data.paymentMethod === null ? f.methods.unspecified : undefined}
              disabled={busy}
              className="dc-protocol-payment-method"
            />
          )}
          <div className="dc-field dc-protocol-payment-amount">
            <label htmlFor={amountInputId} className="dc-label">
              {f.fields.amount}
            </label>
            <input
              id={amountInputId}
              type="number"
              inputMode="numeric"
              min={0}
              max={100000}
              step={1}
              className="dc-input dc-field-mono"
              disabled={busy || data.paymentStatus === 'pro_bono'}
              value={data.paymentStatus === 'pro_bono' ? 0 : data.paymentAmount}
              onChange={(event) => handlePaymentAmountChange(event.target.value)}
            />
          </div>
        </section>
      )}
      <div className="dc-protocol-toolbar studio-footer">
        <div className="dc-protocol-files">
          <Button
            size="sm"
            isDisabled={blocked || busy || !!exporting}
            aria-label={exporting === 'print' ? t.pdf.exporting : t.pdf.exportAction}
            className="dc-protocol-export"
            onPress={() => void exportPdf('print')}
          >
            <Icon name="fileText" />
            <span>{exporting === 'print' ? t.pdf.exporting : t.pdf.exportAction}</span>
          </Button>
          <Button
            size="sm"
            className="dc-protocol-editable"
            isDisabled={blocked || busy || !!exporting}
            onPress={() => void exportPdf('editable')}
          >
            <Icon name="edit" />
            {exporting === 'editable' ? t.pdf.exporting : t.pdf.editableAction}
          </Button>
          <Button
            size="sm"
            aria-label={t.pdf.printAction}
            className="dc-protocol-print"
            isDisabled={blocked || busy}
            onPress={() => window.print()}
          >
            <Icon name="printer" />
            <span>{t.pdf.printAction}</span>
          </Button>
        </div>
        <div className="dc-protocol-finish">
          {client && data.status === 'in_lucru' && (
            <Button size="sm" isDisabled={busy} variant="primary" onPress={() => setCheckout(true)}>
              Încheie ședința
            </Button>
          )}
          <Button size="sm" isDisabled={busy} onPress={() => void finish(false)}>
            {p.saveAndClose}
          </Button>
          {(data.status === 'in_lucru' || retryNext) && (
            <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void finish(true)}>
              {data.status === 'in_lucru'
                ? p.finalizeAndNext
                : 'Reîncearcă deschiderea ședinței următoare'}
            </Button>
          )}
        </div>
      </div>
      {historyOpen && (
        <RevisionsSheet
          data={data}
          onRestore={(previous) => {
            const store = useEntities.getState();
            const live = selectSession(store, sessionId);
            if (!current() || !live || pending.current || live.conflicts.length) {
              toast('Verifică diferențele din ședință înainte de restaurare.', { tone: 'warning' });
              return;
            }
            const savedAt = nowMs();
            store.appendRevision(
              sessionId,
              { id: uuid7(), savedAt, deviceId: vault.deviceId, ...capture(live.data) },
              savedAt,
            );
            const { q1, q2, q3, q4, q5 } = previous;
            store.put('session', sessionId, { q1, q2, q3, q4, q5, editedAfterFinalizeAt: savedAt });
            revisionRecordedRef.current = true;
            setHistoryOpen(false);
            toast('Răspunsurile au fost restaurate. Versiunea înlocuită rămâne în istoric.', {
              tone: 'success',
            });
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </WorkspaceShell>
  );
}
