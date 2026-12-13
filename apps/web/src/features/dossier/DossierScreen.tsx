import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { formatClientLabel, type ClientData } from '@dc/shared';
import { selectClient, selectSessionsForClient, useEntities } from '../../local/entities';
import { createSessionRecord, deleteClientCascade } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtCount, t } from '../../text/ro';
import { Banner, Button, ConfirmCodeDialog, Icon, toast } from '../../ui';
import { SaveBadge } from '../settings/SettingsStatus';
import { GeneralTab } from './GeneralTab';
import { SessionsTab } from './SessionsTab';
import { PlanTab } from './PlanTab';
import './dossier.css';

const d = t.dossier;
const tabs = ['general', 'sessions', 'plan'] as const;

export function DossierScreen() {
  const { clientId = '' } = useParams();
  return <Dossier key={clientId} clientId={clientId} />;
}

function Dossier({ clientId }: { clientId: string }) {
  const client = useEntities((state) => selectClient(state, clientId));
  const sessions = useEntities(useShallow((state) => selectSessionsForClient(state, clientId)));
  const navigate = useNavigate();
  const [active, setActive] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const prefix = useId();
  const epoch = vault.epoch;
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
        const id = await createSessionRecord(clientId);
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
          <Button variant="danger" isDisabled={busy} onPress={() => setConfirming(true)}>
            {d.deleteDossier}
          </Button>
        </div>
      </header>
      {client.conflicts.length > 0 && (
        <Banner tone="warning" title={t.conflicts.bannerTitle}>
          {t.conflicts.bannerDescription}
        </Banner>
      )}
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
            {name === 'sessions' ? ' (' + sessions.length + ')' : ''}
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
        </div>
      ))}
      <ConfirmCodeDialog
        key={data.code}
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={d.deleteTitle}
        description={d.deleteWarning(label, sessions.length)}
        expectedCode={data.code}
        confirmLabel={d.deleteConfirm}
        onConfirm={() => run('delete')}
      />
    </section>
  );
}
