import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import {
  addDaysIso,
  expandAppointmentOccurrences,
  formatClientLabel,
  type ClientData,
} from '@dc/shared';
import { downloadBlob } from '../../lib/download';
import { buildFinancialCsv, financialCsvFilename } from '../../lib/financial';
import {
  hasClientPhq9Risk,
  selectAppointmentsForClient,
  selectClient,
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
import './dossier.css';

const d = t.dossier;
const tabs = ['general', 'sessions', 'plan', 'appointments', 'scales', 'documents'] as const;

export function DossierScreen() {
  const { clientId = '' } = useParams();
  return <Dossier key={clientId} clientId={clientId} />;
}

function Dossier({ clientId }: { clientId: string }) {
  const client = useEntities((state) => selectClient(state, clientId));
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));
  const appointments = useEntities(
    useShallow((state) => selectAppointmentsForClient(state, clientId)),
  );
  const scales = useEntities(useShallow((state) => selectScalesForClient(state, clientId)));
  const documents = useEntities(useShallow((state) => selectDocumentsForClient(state, clientId)));
  const phq9Risk = useEntities((state) => hasClientPhq9Risk(state, clientId));
  const navigate = useNavigate();
  const [active, setActive] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const prefix = useId();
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
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () => mounted.current && vault.isUnlocked() && vault.epoch === epoch;
  const back = (
    <Link className="dc-dossier-back" to="/biblioteca">
      {d.backToLibrary}
    </Link>
  );
  if (!client)
    return (
      <section className="dc-page-card">
        <h2>Dosarul nu a fost găsit</h2>
        {back}
      </section>
    );

  const { data } = client;
  const label = formatClientLabel(data.number, data.code);
  function save(patch: Partial<ClientData>) {
    const store = useEntities.getState();
    if (current() && selectClient(store, clientId)) store.put('client', clientId, patch);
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
            toast(d.deletedToast(label), { tone: 'success' });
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
    <section className="dc-page-card dc-dossier">
      {back}
      <header className="dc-dossier-header">
        <h2>
          Dosar <span className="dc-dossier-number">{label}</span>
        </h2>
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
        <div className="dc-dossier-row">
          {newSession}
          <Button aria-pressed={data.pinned} onPress={() => save({ pinned: !data.pinned })}>
            <Icon name={data.pinned ? 'pinFilled' : 'pin'} className="dc-icon-sm" />
            {data.pinned ? 'Demarchează' : 'Marchează'}
          </Button>
          <Button
            aria-pressed={data.supervision}
            onPress={() => save({ supervision: !data.supervision })}
          >
            <Icon name="flag" className="dc-icon-sm" />
            {data.supervision ? t.supervision.unmarkDossier : t.supervision.markDossier}
          </Button>
          <Button onPress={() => setSummaryOpen(true)}>{t.supervision.pdfAction}</Button>
          <Button variant="danger" isDisabled={busy} onPress={() => setConfirming(true)}>
            {d.deleteDossier}
          </Button>
        </div>
        {phq9Risk && (
          <Banner tone="danger" title={t.scales.phq9Item9AlertTitle}>
            {t.scales.phq9Item9AlertBody}
          </Banner>
        )}
      </header>
      <ConflictBanner record={client} />
      <div className="dc-tabs-list" role="tablist" aria-label={d.tabsLabel}>
        {tabs.map((name, index) => (
          <button
            type="button"
            role="tab"
            key={name}
            id={prefix + name}
            aria-controls={prefix + 'panel' + name}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const next =
                (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
              setActive(next);
              document.getElementById(prefix + tabs[next])?.focus();
            }}
          >
            {d.tabs[name]}
            {name === 'sessions'
              ? ' (' + sessions.length + ')'
              : name === 'appointments'
                ? ' (' + upcomingAppointmentsCount + ')'
                : name === 'scales'
                  ? ' (' + scales.length + ')'
                  : name === 'documents'
                    ? ' (' + documents.length + ')'
                    : ''}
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
          <Button type="button" variant="secondary" isDisabled={busy} onPress={exportFinancialCsv}>
            {d.deleteExportCsv}
          </Button>
        }
        onConfirm={() => run('delete')}
      />
    </section>
  );
}
