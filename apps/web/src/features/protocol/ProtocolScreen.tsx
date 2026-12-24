import { SessionStudio } from './SessionStudio';
import {
  formatProtocolNumber,
  protocolPdfFilename,
  IsoDateSchema,
  uuid7,
  type PaymentMethod,
  type PaymentStatus,
  type SessionData,
} from '@terafolio/shared';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useFound } from '../../lib/found';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { selectClient, selectProfile, selectSession, useEntities } from '../../local/entities';
import { canExportProtocol, closeOrDiscardSession } from '../../local/numbering';
import { loadPracticeLogo } from '../../local/logo';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { fmtDate, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon, SelectField, Sheet, toast } from '../../ui';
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
  const { mark } = useFound();
  const [focusMode, setFocusMode] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const hidden = useNamesHidden();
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
        <section className="tf-page-card">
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
        <span className="tf-print-only" aria-hidden="true" data-value={labels[field]} />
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
  /** Answers save themselves, so leaving is enough. A session left empty gives its number back. */
  async function leave() {
    if (!current() || pending.current || !selectSession(useEntities.getState(), sessionId)) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await closeOrDiscardSession(sessionId);
      if (!current()) return;
      if (result === 'discarded') toast(p.discardedToast);
      void navigate(dossier);
    } catch {
      if (!current()) return;
      toast(
        saveQueue.has(sessionId)
          ? 'Salvarea este în așteptare. Nu închide aplicația.'
          : 'Operația nu a putut fi finalizată. Verifică dosarul.',
        { tone: 'warning' },
      );
      if (!selectSession(useEntities.getState(), sessionId)) void navigate(dossier);
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  const running = data.status === 'in_lucru';
  const person = client && visibleClient(client, hidden).data;
  const name = person?.displayName?.trim() || person?.code || '';
  const templateFits =
    running &&
    !focusMode &&
    !!template &&
    accpiAnswers.some(({ field }) => template[field].trim() && !data[field].trim());
  function applyTemplate() {
    const live = selectSession(useEntities.getState(), sessionId);
    if (!template || !live || live.data.status !== 'in_lucru' || !beforeMutate()) return;
    const patch: Partial<SessionData> = {};
    for (const { field } of accpiAnswers)
      if (template[field].trim() && !live.data[field].trim()) patch[field] = template[field];
    if (Object.keys(patch).length) useEntities.getState().put('session', sessionId, patch);
  }
  return (
    <WorkspaceShell focusMode={focusMode} onToggleFocus={() => setFocusMode((value) => !value)}>
      <SessionStudio
        id={sessionId}
        data={data}
        client={client}
        name={name}
        busy={busy}
        focus={focusMode}
        end={checkout}
        setEnd={setCheckout}
        back={
          focusMode ? (
            <button
              type="button"
              className="studio-back"
              aria-label={p.focusExit}
              title={p.focusExit}
              onClick={() => setFocusMode(false)}
            >
              <Icon name="minimize" />
            </button>
          ) : (
            <Link
              to={dossier}
              className="studio-back"
              aria-label={p.backToDossier}
              title={p.backToDossier}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                void leave();
              }}
            >
              <Icon name="chevronLeft" />
            </Link>
          )
        }
        more={() => setMenuOpen(true)}
      />
      <div className="protocol-notices">
        <SaveBadge quiet />
        {data.supervision && !focusMode && (
          <span className="tf-supervision-badge">{t.supervision.sessionBadge}</span>
        )}
        {templateFits && (
          <Button size="sm" isDisabled={busy} onPress={applyTemplate}>
            {p.applyTemplate}
          </Button>
        )}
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
        className="tf-accpi-sheet"
        data-print-blocked={blocked}
        data-header={headerOpen ? 'open' : 'closed'}
      >
        {/* Phones start at the first question. Paper and PDF always carry the whole header. */}
        <button
          type="button"
          className="tf-accpi-toggle"
          aria-expanded={headerOpen}
          onClick={() => setHeaderOpen(!headerOpen)}
        >
          <span>
            <strong>{name || labels.protocolLabel}</strong> Ședința {labels.sessionLabel} ·{' '}
            {fmtDate(data.date)}
          </span>
          <span>
            Antet <Icon name="chevronRight" className="tf-icon-sm" />
          </span>
        </button>
        <header className="tf-accpi-header">
          {logoUrl ? (
            <img className="tf-accpi-logo" src={logoUrl} alt={t.profile.logoTitle} />
          ) : (
            <img
              className="tf-accpi-banner"
              src={accpiHeader}
              alt="ACCPI"
              width="1600"
              height="313"
            />
          )}
          <h1>{p.title}</h1>
          <label className="tf-accpi-number">
            <span>{p.numberBoxLabel}</span>
            {labelInput('protocolLabel', p.numberLabel)}
          </label>
          <em>{p.documentSubtitle(data.durationMin)}</em>
          <span id={hintId} className="sr-only">
            {p.headerHint}
          </span>
        </header>
        {data.editedAfterFinalizeAt !== null && (
          <p className="tf-accpi-edited">
            {p.editedAfterFinalizeAt(fmtDate(data.editedAfterFinalizeAt))}
          </p>
        )}
        <div className="tf-accpi-meta">
          <label>
            {p.meta.date}
            <span className="tf-print-only" aria-hidden="true" data-value={fmtDate(data.date)} />
            <input
              type="date"
              disabled={busy}
              value={data.date}
              onChange={(event) => save('date', event.target.value)}
            />
          </label>
          <label>
            {p.meta.therapist}
            <span className="tf-print-only" aria-hidden="true" data-value={data.therapistName} />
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
            className={'tf-accpi-box tf-accpi-box-' + (i + 1)}
            value={data[field]}
            onChange={(value) => save(field, value)}
            mark={mark(field, data[field])}
            disabled={busy}
            ruled
            maxLength={20000}
          />
        ))}
        {data.editedAfterFinalizeAt !== null && (
          <footer className="tf-print-only">
            {p.editedAfterFinalizeFooter(fmtDate(data.editedAfterFinalizeAt))}
          </footer>
        )}
      </article>
      {!focusMode && !running && (
        <section
          className="tf-protocol-payment"
          data-payment-status={data.paymentStatus}
          aria-label={f.fields.status}
        >
          <div className="tf-protocol-payment-group">
            <span className="tf-label">{f.fields.status}</span>
            <div
              className="segments"
              data-glide="payment"
              role="group"
              aria-label={f.fields.status}
            >
              {PAYMENT_STATUSES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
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
              className="tf-protocol-payment-method"
            />
          )}
          <div className="tf-field tf-protocol-payment-amount">
            <label htmlFor={amountInputId} className="tf-label">
              {f.fields.amount}
            </label>
            <input
              id={amountInputId}
              type="number"
              inputMode="numeric"
              min={0}
              max={100000}
              step={1}
              className="tf-input"
              disabled={busy || data.paymentStatus === 'pro_bono'}
              value={data.paymentStatus === 'pro_bono' ? 0 : data.paymentAmount}
              onChange={(event) => handlePaymentAmountChange(event.target.value)}
            />
          </div>
        </section>
      )}
      <div className="protocol-end">
        {running ? (
          client && (
            <Button isDisabled={busy} variant="primary" onPress={() => setCheckout(true)}>
              Încheie ședința
            </Button>
          )
        ) : (
          <>
            <Button
              isDisabled={blocked || busy || !!exporting}
              onPress={() => void exportPdf('print')}
            >
              <Icon name="fileText" />
              {exporting === 'print' ? t.pdf.exporting : t.pdf.exportAction}
            </Button>
            <Button isDisabled={blocked || busy} onPress={() => window.print()}>
              <Icon name="printer" />
              {t.pdf.printAction}
            </Button>
          </>
        )}
      </div>
      {menuOpen && (
        <Sheet title={p.menu} isOpen onOpenChange={() => setMenuOpen(false)}>
          <div className="more-list">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setFocusMode(!focusMode);
              }}
            >
              <Icon name={focusMode ? 'minimize' : 'maximize'} />
              <span>{focusMode ? p.focusExit : p.focusEnter}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={data.supervision}
              onClick={() => {
                setMenuOpen(false);
                toggleSupervision();
              }}
            >
              <Icon name="flag" />
              <span>
                {data.supervision ? t.supervision.unmarkSession : t.supervision.markSession}
              </span>
            </button>
            {data.revisions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setHistoryOpen(true);
                }}
              >
                <Icon name="clock" />
                <span>{t.revisions.button(data.revisions.length)}</span>
                <Icon name="chevronRight" />
              </button>
            )}
          </div>
          <div className="more-list">
            <button
              type="button"
              disabled={blocked || busy || !!exporting}
              onClick={() => {
                setMenuOpen(false);
                void exportPdf('print');
              }}
            >
              <Icon name="fileText" />
              <span>{t.pdf.exportAction}</span>
            </button>
            <button
              type="button"
              disabled={blocked || busy || !!exporting}
              onClick={() => {
                setMenuOpen(false);
                void exportPdf('editable');
              }}
            >
              <Icon name="edit" />
              <span>{t.pdf.editableAction}</span>
            </button>
            <button
              type="button"
              disabled={blocked || busy}
              onClick={() => {
                setMenuOpen(false);
                window.print();
              }}
            >
              <Icon name="printer" />
              <span>{t.pdf.printAction}</span>
            </button>
          </div>
        </Sheet>
      )}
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
