import { Briefing } from './Briefing';
import { CaseStudio } from '../studio/CaseStudio';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pulse } from '../../ui/haptics';
import { Link, useNavigate, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import {
  addDaysIso,
  expandAppointmentOccurrences,
  formatClientLabel,
  type ClientData,
  type DossierSection,
} from '@dc/shared';
import { downloadBlob } from '../../lib/download';
import { buildFinancialCsv, financialCsvFilename } from '../../lib/financial';
import {
  hasClientPhq9Risk,
  selectAppointmentsForClient,
  selectClient,
  selectProfile,
  selectDocumentsForClient,
  selectScalesForClient,
  selectSessionsForClient,
  useEntities,
} from '../../local/entities';
import { createSessionRecord, deleteClientCascade, todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtCount, t } from '../../text/ro';
import { Banner, Button, ConfirmCodeDialog, Icon, toast } from '../../ui';
import { ConflictBanner } from '../conflicts/ConflictBanner';
import { DocumentsTab } from '../documents/DocumentsTab';
import { SupervisionSummaryDialog } from '../supervision/SupervisionSummaryDialog';
import { ScalesTab } from '../scales/ScalesTab';
import { SaveBadge } from '../settings/SettingsStatus';
import { AppointmentsTab } from './AppointmentsTab';
import { GeneralTab } from './GeneralTab';
import { SessionsTab } from './SessionsTab';
import { PlanTab } from './PlanTab';
import { FolderOptions, orderedSections } from './FolderOptions';
import { useSectionSwipe } from './useSectionSwipe';
import { snapshot, startsNoteEdit } from '../../local/note-history';
import './dossier.css';
import './folder-options.css';

const d = t.dossier;

export function DossierScreen() {
  const { clientId = '' } = useParams();
  return <Dossier key={clientId} clientId={clientId} />;
}

function Dossier({ clientId }: { clientId: string }) {
  const Heading = useMediaQuery('(min-width: 1024px)') ? 'h2' : 'h1';
  const hidden = useNamesHidden();
  const original = useEntities((state) => selectClient(state, clientId));
  const client = original && visibleClient(original, hidden);
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));
  const appointments = useEntities(
    useShallow((state) => selectAppointmentsForClient(state, clientId)),
  );
  const scales = useEntities(useShallow((state) => selectScalesForClient(state, clientId)));
  const documents = useEntities(useShallow((state) => selectDocumentsForClient(state, clientId)));
  const phq9Risk = useEntities((state) => hasClientPhq9Risk(state, clientId));
  const navigate = useNavigate();
  const sections = useEntities((state) => selectProfile(state).dossierSections);
  const tabs = useMemo(() => orderedSections(sections), [sections]);
  const [activeName, setActive] = useState<DossierSection>(tabs[0] ?? 'general');
  const active = tabs.indexOf(activeName);
  const lastEdit = useRef<{ value: string; time: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const prefix = useId();
  function activate(index: number, focus = false) {
    const name = tabs[index];
    if (!name) return;
    if (index !== active) pulse();
    setActive(name);
    if (focus) document.getElementById(prefix + name)?.focus();
  }
  const swipe = useSectionSwipe((delta) => activate(active + delta, true));
  const epoch = vault.epoch;
  const today = todayIsoDate();
  const upcomingAppointmentsCount = useMemo(() => {
    const rangeEnd = addDaysIso(today, 90);
    let count = 0;
    for (const appt of appointments) {
      const occurrences = expandAppointmentOccurrences(appt.id, appt.data, today, rangeEnd);
      for (const occ of occurrences) {
        if (occ.status !== 'anulata') count += 1;
      }
    }
    return count;
  }, [appointments, today]);
  useLayoutEffect(() => {
    mounted.current = true;
    heading.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () => mounted.current && vault.isUnlocked() && vault.epoch === epoch;
  const back = (
    <Link className="dc-dossier-back" to="/biblioteca">
      <Icon name="chevronLeft" className="dc-icon-sm" />
      {d.backToLibrary}
    </Link>
  );
  if (!client)
    return (
      <section className="dc-page-card">
        <Heading>Dosarul nu a fost găsit</Heading>
        {back}
      </section>
    );

  const { data } = client;
  const badge: Partial<Record<(typeof tabs)[number], number>> = {
    sessions: sessions.length,
    appointments: upcomingAppointmentsCount,
    scales: scales.length,
    documents: documents.length,
  };
  const label = formatClientLabel(data.number, data.code);
  function save(patch: Partial<ClientData>) {
    const store = useEntities.getState();
    const previous = selectClient(store, clientId)?.data;
    if (!current() || !previous) return;
    if (patch.notes !== undefined && !patch.noteHistory) {
      const now = Date.now();
      const elapsed =
        lastEdit.current?.value === previous.notes ? now - lastEdit.current.time : Infinity;
      lastEdit.current = { value: patch.notes, time: now };
      if (startsNoteEdit(previous.notes, patch.notes, elapsed)) {
        patch = { ...patch, noteHistory: snapshot(previous.noteHistory, previous.notes, 'auto') };
      }
    }
    store.put('client', clientId, patch);
  }
  function exportFinancialCsv() {
    if (!vault.isUnlocked()) return;
    if (!current() || !client) return;
    const csv = buildFinancialCsv(sessions, new Map([[client.id, client]]), {
      clientId: client.id,
    });
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      financialCsvFilename({ dossierNumber: data.number }),
    );
    toast(t.financial.exportCsvSuccess, { tone: 'success' });
  }
  async function run(action: 'create' | 'delete') {
    if (
      !current() ||
      pending.current ||
      selectClient(useEntities.getState(), clientId)?.data.code !== data.code
    )
      return;
    pending.current = true;
    setBusy(true);
    try {
      if (action === 'create') {
        const id = await createSessionRecord(clientId, { isActive: current });
        if (current()) void navigate('/protocoale/' + id);
      } else {
        const result = await deleteClientCascade(clientId);
        if (current()) {
          if (result === 'pending') {
            toast(
              'Ștergerea este în așteptare. Aplicația va reîncerca automat. Nu închide aplicația.',
              {
                tone: 'warning',
              },
            );
          } else {
            toast(d.deletedToast, { tone: 'success' });
          }
          void navigate('/biblioteca', { replace: true });
        }
      }
    } catch {
      if (current())
        toast(
          action === 'create' ? 'Ședința nu a putut fi creată.' : 'Dosarul nu a putut fi șters.',
          { tone: 'danger' },
        );
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  const newSession = (
    <Button variant="primary" isDisabled={busy} onPress={() => void run('create')}>
      {d.newSession}
    </Button>
  );
  return (
    <section
      className="dc-page-card dc-dossier"
      data-folder={data.folderColor}
      {...swipe}
      onBlurCapture={(event) => {
        if (event.target instanceof HTMLTextAreaElement) lastEdit.current = null;
      }}
    >
      <header className="dc-dossier-header">
        <div className="dc-dossier-row dc-dossier-nav">
          {back}
          <FolderOptions
            color={data.folderColor}
            changeColor={(folderColor) => save({ folderColor })}
          />
          <button
            type="button"
            className="dc-btn dc-btn-secondary dc-btn-md dc-dossier-icon"
            aria-pressed={data.pinned}
            onClick={() => save({ pinned: !data.pinned })}
            title={data.pinned ? 'Demarchează' : 'Marchează'}
          >
            <Icon name={data.pinned ? 'pinFilled' : 'pin'} className="dc-icon-sm" />
            <span className="sr-only">{data.pinned ? 'Demarchează' : 'Marchează'}</span>
          </button>
        </div>
        <Heading ref={heading} tabIndex={-1}>
          {data.displayName?.trim() || 'Dosar'} <span className="dc-dossier-number">{label}</span>
        </Heading>
        <div className="dc-dossier-row">
          <span className="dc-status-pill" data-status={data.status}>
            <span className="dc-status-dot" aria-hidden="true" />
            {t.library.status[data.status]}
          </span>
          <span>{fmtCount(sessions.length, 'ședință', 'ședințe')}</span>
          {data.supervision && (
            <span className="dc-supervision-badge">{t.supervision.dossierBadge}</span>
          )}
          <SaveBadge />
        </div>
        {data.numberProvisional && (
          <p className="muted">
            <strong className="dc-dossier-tag">{t.library.provisional}</strong>{' '}
            {t.protocol.provisionalClientBlocked}
          </p>
        )}
        <div className="dc-dossier-row dc-dossier-actions">
          {newSession}
          <Button
            aria-pressed={data.supervision}
            aria-label={data.supervision ? t.supervision.unmarkDossier : t.supervision.markDossier}
            className="dc-dossier-secondary"
            onPress={() => save({ supervision: !data.supervision })}
          >
            <Icon name="flag" className="dc-icon-sm" />
            <span>
              {data.supervision ? t.supervision.unmarkDossier : t.supervision.dossierBadge}
            </span>
          </Button>
          <Button
            onPress={() => setSummaryOpen(true)}
            className="dc-dossier-secondary"
            aria-label={t.supervision.pdfAction}
          >
            <Icon name="fileText" className="dc-icon-sm" />
            <span>{t.supervision.pdfAction}</span>
          </Button>
          <button
            type="button"
            className="dc-btn dc-btn-danger dc-btn-md dc-dossier-icon"
            disabled={busy}
            title={d.deleteDossier}
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" className="dc-icon-sm" />
            <span className="sr-only">{d.deleteDossier}</span>
          </button>
        </div>
        {phq9Risk && (
          <Banner tone="danger" title={t.scales.phq9Item9AlertTitle}>
            {t.scales.phq9Item9AlertBody}
          </Banner>
        )}
      </header>
      <ConflictBanner record={client} />
      <Briefing client={client} sessions={sessions} save={save} today={today} />
      {activeName === 'general' && <CaseStudio client={client} sessions={sessions} save={save} />}
      <div className="dc-tabs-list" role="tablist" aria-label={d.tabsLabel}>
        {tabs.map((name, index) => (
          <button
            type="button"
            role="tab"
            aria-label={
              badge[name] === undefined ? d.tabs[name] : d.tabs[name] + ' (' + badge[name] + ')'
            }
            key={name}
            id={prefix + name}
            aria-controls={prefix + 'panel' + name}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => activate(index)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
              activate(next, true);
            }}
          >
            {d.tabs[name]}
            {badge[name] !== undefined && (
              <span className={badge[name] === 0 ? 'sr-only' : undefined}>
                {' (' + badge[name] + ')'}
              </span>
            )}
          </button>
        ))}
      </div>
      {tabs.map((name, index) => (
        <div
          key={name}
          role="tabpanel"
          id={prefix + 'panel' + name}
          aria-labelledby={prefix + name}
          hidden={active !== index}
        >
          {name === 'general' && <GeneralTab client={client} save={save} />}
          {active === index && name === 'sessions' && (
            <SessionsTab sessions={sessions} newSession={newSession} />
          )}
          {active === index && name === 'plan' && <PlanTab data={data} save={save} />}
          {active === index && name === 'appointments' && <AppointmentsTab clientId={clientId} />}
          {active === index && name === 'scales' && <ScalesTab clientId={clientId} />}
          {active === index && name === 'documents' && <DocumentsTab clientId={clientId} />}
        </div>
      ))}
      <SupervisionSummaryDialog
        clientId={clientId}
        isOpen={summaryOpen}
        onOpenChange={setSummaryOpen}
      />
      <ConfirmCodeDialog
        key={data.code}
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={d.deleteTitle}
        description={d.deleteWarningAll(label, sessions.length, appointments.length)}
        expectedCode={data.code}
        confirmLabel={d.deleteConfirm}
        extraAction={
          <>
            {data.status !== 'incheiat' && (
              <>
                <span className="muted">
                  Poți păstra dosarul și programările marcând dosarul ca încheiat. Îl poți reactiva
                  oricând din „Date generale”.
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => {
                    if (!current() || pending.current) return;
                    save({ status: 'incheiat' });
                    setConfirming(false);
                    toast('Dosar marcat ca încheiat.', { tone: 'success' });
                  }}
                >
                  Marchează ca încheiat
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="secondary"
              isDisabled={busy}
              onPress={exportFinancialCsv}
            >
              {d.deleteExportCsv}
            </Button>
          </>
        }
        onConfirm={() => run('delete')}
      />
    </section>
  );
}
