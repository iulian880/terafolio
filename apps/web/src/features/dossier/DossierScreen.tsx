import { SummaryTab } from './SummaryTab';
import { MoreTab } from './MoreTab';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { pulse } from '../../ui/haptics';
import { Link, useNavigate, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import {
  addDaysIso,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  formatClientLabel,
  formatDossierNumber,
  type ClientData,
  type DossierSection,
} from '@terafolio/shared';
import { downloadBlob } from '../../lib/download';
import { useFound } from '../../lib/found';
import { buildFinancialCsv, financialCsvFilename } from '../../lib/financial';
import {
  clientRiskScale,
  selectAppointmentsForClient,
  selectClient,
  selectProfile,
  selectDocumentsForClient,
  selectScalesForClient,
  selectSessionsForClient,
  useEntities,
  selectReceipts,
} from '../../local/entities';
import { createSessionRecord, deleteClientCascade, todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtCount, t } from '../../text/ro';
import { Banner, Button, ConfirmCodeDialog, Icon, toast } from '../../ui';
import { ConflictBanner } from '../conflicts/ConflictBanner';
import { DocumentsTab } from '../documents/DocumentsTab';
import { SupervisionSummaryDialog } from '../supervision/SupervisionSummaryDialog';
import { riskOf, SCALE_SHORT_LABELS } from '../scales/labels';
import { ScalesTab } from '../scales/ScalesTab';
import { SaveBadge } from '../settings/SettingsStatus';
import { AppointmentsTab } from './AppointmentsTab';
import { GeneralTab } from './GeneralTab';
import { SessionsTab } from './SessionsTab';
import { PlanTab } from './PlanTab';
import { orderedSections, VISIBLE_SECTIONS } from './FolderOptions';
import { clothOf, practiceIndex } from '../library/library-utils';
import { useSectionSwipe } from './useSectionSwipe';
import { snapshot, startsNoteEdit } from '../../local/note-history';
import './dossier.css';
import './folder-options.css';

const d = t.dossier;
type View = 'summary' | 'more' | DossierSection;
// Four tabs must fit in one row of a phone.
const tabNames: Record<View, string> = {
  summary: 'Rezumat',
  more: 'Mai multe',
  general: 'Date',
  sessions: 'Ședințe',
  plan: 'Plan',
  appointments: 'Programări',
  scales: 'Scale',
  documents: 'Documente',
};
const time = new Intl.DateTimeFormat('ro-RO', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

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
  const receipts = useEntities(
    (state) => selectReceipts(state).filter(({ data }) => data.clientId === clientId).length,
  );
  const appointments = useEntities(
    useShallow((state) => selectAppointmentsForClient(state, clientId)),
  );
  const scales = useEntities(useShallow((state) => selectScalesForClient(state, clientId)));
  const documents = useEntities(useShallow((state) => selectDocumentsForClient(state, clientId)));
  const riskScale = useEntities((state) => clientRiskScale(state, clientId));
  const risk = riskScale && riskOf(riskScale);
  const navigate = useNavigate();
  const sections = useEntities((state) => selectProfile(state).dossierSections);
  const order = useMemo(() => orderedSections(sections), [sections]);
  const tabs = useMemo<View[]>(
    () => ['summary', ...order.slice(0, VISIBLE_SECTIONS), 'more'],
    [order],
  );
  const rest = order.slice(VISIBLE_SECTIONS);
  const [activeName, setActive] = useState<View>('summary');
  const [turn, setTurn] = useState<'next' | 'back'>();
  const { found, key } = useFound();
  const [opened, setOpened] = useState<string>();
  if (found && opened !== key) {
    setOpened(key);
    setActive(found.field === 'notes' ? 'summary' : found.field === 'reason' ? 'general' : 'plan');
  }
  // A section opened from the list keeps "Mai multe" selected.
  const active = tabs.includes(activeName) ? tabs.indexOf(activeName) : tabs.length - 1;
  const sectionHeading = useRef<HTMLButtonElement>(null);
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
    if (index !== active) {
      pulse();
      setTurn(index > active ? 'next' : 'back');
    }
    // A place found by the search is behind once the person moves on by themselves.
    if (found) void navigate('.', { replace: true });
    setActive(name);
    if (focus) document.getElementById(prefix + name)?.focus();
  }
  // The focus moves together with the section. One frame later it could be taken from a field
  // that somebody is already writing in, and the text would be lost.
  function openSection(name: DossierSection) {
    pulse();
    flushSync(() => setActive(name));
    if (tabs.includes(name)) document.getElementById(prefix + name)?.focus();
    else sectionHeading.current?.focus();
  }
  function backToList(name: View) {
    flushSync(() => setActive('more'));
    document
      .getElementById(prefix + 'panelmore')
      ?.querySelector<HTMLElement>('[data-section="' + name + '"]')
      ?.focus();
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
  const nextAppointment = useMemo(
    () => practiceIndex(appointments, [], today, time.format(new Date())).next.get(clientId),
    [appointments, clientId, today],
  );
  useLayoutEffect(() => {
    mounted.current = true;
    heading.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () => mounted.current && vault.isUnlocked() && vault.epoch === epoch;
  if (!client)
    return (
      <section className="tf-page-card">
        <Heading>Dosarul nu a fost găsit</Heading>
        <Link className="tf-dossier-back" to="/biblioteca">
          <Icon name="chevronLeft" className="tf-icon-sm" />
          {d.backToLibrary}
        </Link>
      </section>
    );

  const { data } = client;
  const badge: Partial<Record<DossierSection, number>> = {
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
  const sectionTitle = (name: View) =>
    name === 'summary' || name === 'more' ? tabNames[name] : d.tabs[name];
  const panel = (name: View) => (
    <>
      {name === 'general' && <GeneralTab client={client} save={save} />}
      {name === 'sessions' && (
        <SessionsTab
          sessions={sessions}
          newSession={newSession}
          number={formatDossierNumber(data.number)}
        />
      )}
      {name === 'plan' && <PlanTab data={data} save={save} />}
      {name === 'appointments' && <AppointmentsTab clientId={clientId} />}
      {name === 'scales' && <ScalesTab clientId={clientId} />}
      {name === 'documents' && <DocumentsTab clientId={clientId} />}
    </>
  );
  return (
    <section
      className="tf-page-card tf-dossier"
      data-folder={data.folderColor}
      data-cloth={clothOf(data)}
      data-turn={turn}
      {...swipe}
      onBlurCapture={(event) => {
        if (event.target instanceof HTMLTextAreaElement) lastEdit.current = null;
      }}
    >
      <header className="tf-dossier-header">
        <div className="dossier-cover">
          <Link className="cover-button" to="/biblioteca" aria-label={d.backToLibrary}>
            <Icon name="chevronLeft" />
          </Link>
          <div className="cover-plate">
            <Heading ref={heading} tabIndex={-1}>
              {data.displayName?.trim() || 'Dosar'}{' '}
              <span className="tf-dossier-number">{label}</span>
            </Heading>
            <p>
              <span className="tf-status-pill" data-status={data.status}>
                <span className="tf-status-dot" aria-hidden="true" />
                {t.library.status[data.status]}
              </span>
              <span>{fmtCount(sessions.length, 'ședință', 'ședințe')}</span>
              {data.supervision && (
                <span className="tf-supervision-badge">{t.supervision.dossierBadge}</span>
              )}
            </p>
          </div>
          <button
            type="button"
            className="cover-button"
            aria-pressed={data.pinned}
            onClick={() => save({ pinned: !data.pinned })}
            title={data.pinned ? 'Demarchează' : 'Marchează'}
          >
            <Icon name={data.pinned ? 'pinFilled' : 'pin'} />
            <span className="sr-only">{data.pinned ? 'Demarchează' : 'Marchează'}</span>
          </button>
          <div className="cover-action">{newSession}</div>
        </div>
        <SaveBadge quiet />
        {data.numberProvisional && (
          <p className="muted">
            <strong className="tf-dossier-tag">{t.library.provisional}</strong>{' '}
            {t.protocol.provisionalClientBlocked}
          </p>
        )}
        {risk && riskScale && (
          <Banner
            tone="danger"
            title={t.scales.riskAlertTitle(SCALE_SHORT_LABELS[riskScale], risk.no)}
          >
            {t.scales.riskAlertBody(risk.no)}
          </Banner>
        )}
      </header>
      <ConflictBanner record={client} />
      <div
        className="segments dossier-tabs"
        data-glide="dossier"
        role="tablist"
        aria-label={d.tabsLabel}
      >
        {tabs.map((name, index) => {
          const section = name === 'summary' || name === 'more' ? undefined : name;
          const count = section && badge[section];
          const label = section ? d.tabs[section] : tabNames[name];
          return (
            <button
              type="button"
              role="tab"
              aria-label={count === undefined ? label : label + ' (' + count + ')'}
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
              {tabNames[name]}
              {!!count && <small aria-hidden="true">{count}</small>}
            </button>
          );
        })}
      </div>
      {tabs.map((name, index) => (
        <div
          key={name}
          role="tabpanel"
          id={prefix + 'panel' + name}
          aria-labelledby={prefix + name}
          hidden={active !== index}
        >
          {active === index && name === 'summary' && (
            <SummaryTab
              client={client}
              sessions={sessions}
              save={save}
              today={today}
              next={nextAppointment}
              open={openSection}
            />
          )}
          {active === index &&
            name === 'more' &&
            (activeName === 'more' ? (
              <MoreTab
                client={client}
                sessions={sessions}
                save={save}
                sections={rest}
                counts={badge}
                open={openSection}
                summary={() => setSummaryOpen(true)}
                remove={() => setConfirming(true)}
                busy={busy}
              />
            ) : (
              <>
                <button
                  type="button"
                  ref={sectionHeading}
                  className="dossier-section-back"
                  aria-label={'Înapoi la „Mai multe” din ' + sectionTitle(activeName)}
                  onClick={() => backToList(activeName)}
                >
                  <Icon name="chevronLeft" className="tf-icon-sm" />
                  <strong>{sectionTitle(activeName)}</strong>
                </button>
                {panel(activeName)}
              </>
            ))}
          {active === index && name !== 'summary' && name !== 'more' && panel(name)}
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
            {receipts > 0 && (
              <span className="muted">
                {fmtCount(receipts, 'chitanță emisă rămâne', 'chitanțe emise rămân')} în Financiar,
                cu numele plătitorului: legea cere păstrarea lor 5 ani.
              </span>
            )}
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
