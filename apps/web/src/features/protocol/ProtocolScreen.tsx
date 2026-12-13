import {
  formatProtocolNumber,
  protocolPdfFilename,
  IsoDateSchema,
  uuid7,
  type SessionData,
} from '@dc/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { selectClient, selectProfile, selectSession, useEntities } from '../../local/entities';
import {
  canExportProtocol,
  closeOrDiscardSession,
  finalizeAndOpenNext,
} from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { fmtDate, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon, toast } from '../../ui';
import { ConflictBanner } from '../conflicts/ConflictBanner';
import { SaveBadge } from '../settings/SettingsStatus';
import { RevisionsSheet } from './RevisionsSheet';
import './protocol.css';

const p = t.protocol;
const questions = Object.keys(p.questions) as (keyof typeof p.questions)[];
function capture({ date, q1, q2, q3, q4, q5 }: SessionData) {
  return { date, q1, q2, q3, q4, q5 };
}
export function ProtocolScreen() {
  const { sessionId = '' } = useParams();
  return <Protocol key={sessionId + '-' + vault.epoch} sessionId={sessionId} />;
}
function Protocol({ sessionId }: { sessionId: string }) {
  const session = useEntities((state) => selectSession(state, sessionId));
  const client = useEntities((state) => session && selectClient(state, session.data.clientId));
  const navigate = useNavigate();
  const [focusMode, setFocusMode] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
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
  const pending = useRef(false);
  const mounted = useRef(false);
  const snapshot = useRef<ReturnType<typeof capture> | null>(null);
  const revisionRecordedRef = useRef(false);
  const epoch = vault.epoch;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (session?.data.status === 'finalizata' && !snapshot.current)
      snapshot.current = capture(session.data);
  }, [session]);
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
  const dossier = '/biblioteca/' + data.clientId;
  async function exportPdf() {
    if (blocked || !current() || pending.current || exporting) return;
    setExporting(true);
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
      const { buildProtocolPdf } = await import('../../pdf/protocol-pdf');
      if (!available()) return;
      const blob = await buildProtocolPdf({
        session: data,
        client: client?.data,
        practiceName: selectProfile(useEntities.getState()).practiceName,
      });
      if (!available()) return;
      await shareOrDownloadPdf(
        blob,
        protocolPdfFilename(data.protocolNo, client?.data.code ?? '', data.sessionNo),
        t.pdf.shareTitle(formatProtocolNumber(data.protocolNo)),
        available,
      );
    } catch {
      if (current()) toast(t.pdf.exportError, { tone: 'danger' });
    } finally {
      if (current()) setExporting(false);
    }
  }

  function beforeMutate() {
    const store = useEntities.getState();
    const live = selectSession(store, sessionId);
    if (!current() || pending.current || !live) return false;
    if (live.data.status === 'finalizata' && !revisionRecordedRef.current) {
      const now = Date.now();
      store.appendRevision(
        sessionId,
        {
          id: uuid7(),
          savedAt: now,
          deviceId: vault.deviceId,
          ...(snapshot.current ?? capture(live.data)),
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
      ...(live.data.status === 'finalizata' && field !== 'therapistName'
        ? { editedAfterFinalizeAt: Date.now() }
        : {}),
    });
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
      <div className="dc-protocol-toolbar">
        <Link to={dossier}>{p.backToDossier}</Link>
        <SaveBadge />
        <Button size="sm" onPress={() => setFocusMode(!focusMode)}>
          <Icon name={focusMode ? 'minimize' : 'maximize'} />
          {focusMode ? p.focusExit : p.focusEnter}
        </Button>
        {data.revisions.length > 0 && (
          <Button size="sm" onPress={() => setHistoryOpen(true)}>
            {t.revisions.button(data.revisions.length)}
          </Button>
        )}
        <Button
          size="sm"
          isDisabled={blocked || busy || exporting}
          onPress={() => void exportPdf()}
        >
          {exporting ? t.pdf.exporting : t.pdf.exportAction}
        </Button>
        <Button size="sm" isDisabled={blocked || busy} onPress={() => window.print()}>
          {t.pdf.printAction}
        </Button>
        <Button size="sm" isDisabled={busy} onPress={() => void finish(false)}>
          {p.saveAndClose}
        </Button>
        {(data.status === 'in_lucru' || retryNext) && (
          <Button size="sm" variant="primary" isDisabled={busy} onPress={() => void finish(true)}>
            {data.status === 'in_lucru'
              ? p.finalizeAndNext
              : 'Reîncearcă deschiderea ședinței următoare'}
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
      <article className="dc-accpi-sheet" data-print-blocked={blocked}>
        <header className="dc-accpi-header">
          <svg width="64" height="56" viewBox="0 0 64 56" aria-hidden="true">
            <g stroke="currentColor" fill="none" strokeWidth="1.5">
              <circle cx="23" cy="21" r="15" />
              <circle cx="41" cy="21" r="15" />
              <path d="M32 9v32" />
            </g>
            <text x="32" y="53" fontSize="12" textAnchor="middle" fill="currentColor">
              ACCPI
            </text>
          </svg>
          <div>
            <h1>{p.title}</h1>
            <em>{p.subtitle(data.durationMin)}</em>
          </div>
          <div className="dc-accpi-number">
            <span>{p.numberBoxLabel}</span>
            <strong>
              {data.protocolProvisional
                ? t.library.provisional
                : formatProtocolNumber(data.protocolNo)}
            </strong>
          </div>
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
              value={data.therapistName}
              maxLength={120}
              onChange={(event) => save('therapistName', event.target.value)}
            />
          </label>
          <div>
            {p.meta.clientId}
            <strong>{data.clientLabel}</strong>
          </div>
          <div>
            {p.meta.sessionNo}
            <strong>{data.sessionNo}</strong>
          </div>
        </div>
        {questions.map((field, i) => (
          <AutoGrowTextarea
            key={field}
            label={p.questions[field]}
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
      {historyOpen && <RevisionsSheet data={data} onClose={() => setHistoryOpen(false)} />}
    </WorkspaceShell>
  );
}
