import { useMemo, useState } from 'react';
import { Outlet, useNavigate, useParams } from 'react-router';
import {
  selectAllSessions,
  selectClients,
  selectTodayAppointmentClientCount,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { BinderShelf } from './BinderShelf';
import { ClientTable } from './ClientTable';
import {
  countSessionsByClient,
  filterAndSortClients,
  readLibraryViewMode,
  readStoredLibraryViewMode,
  writeLibraryViewMode,
  type LibraryStatusFilter,
  type LibraryViewMode,
} from './library-utils';
import { NewClientSheet } from './NewClientSheet';
import './library.css';

const STATUS_FILTERS: readonly {
  readonly value: LibraryStatusFilter;
  readonly label: string;
}[] = [
  { value: 'toate', label: t.library.filterAll },
  { value: 'activ', label: t.library.status.activ },
  { value: 'pauza', label: t.library.status.pauza },
  { value: 'incheiat', label: t.library.status.incheiat },
];

export function LibraryScreen() {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const { clientId } = useParams<{ clientId?: string }>();
  const navigate = useNavigate();

  const records = useEntities((s) => s.records);
  const allClients = useMemo(() => selectClients({ records }), [records]);
  const allSessions = useMemo(() => selectAllSessions({ records }), [records]);
  const sessionCounts = useMemo(() => countSessionsByClient(allSessions), [allSessions]);
  const todayAppointmentsCount = useMemo(
    () => selectTodayAppointmentClientCount({ records }, todayIsoDate()),
    [records],
  );

  const [userViewMode, setUserViewMode] = useState<LibraryViewMode | null>(
    readStoredLibraryViewMode,
  );
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<LibraryStatusFilter>('toate');
  const [supervisionOnly, setSupervisionOnly] = useState(false);
  const [newSheetOpen, setNewSheetOpen] = useState(false);

  const viewMode: LibraryViewMode =
    userViewMode ?? readLibraryViewMode(isDesktop, allClients.length);

  const filteredClients = useMemo(
    () => filterAndSortClients(allClients, query, statusFilter, supervisionOnly),
    [allClients, query, statusFilter, supervisionOnly],
  );

  const handleSelectViewMode = (mode: LibraryViewMode) => {
    setUserViewMode(mode);
    writeLibraryViewMode(mode);
  };

  const handleTogglePin = (client: ClientRecord) => {
    useEntities.getState().put('client', client.id, { pinned: !client.data.pinned });
  };

  const handleResetFilters = () => {
    setQuery('');
    setStatusFilter('toate');
    setSupervisionOnly(false);
  };

  if (!isDesktop && clientId) {
    return (
      <WorkspaceShell>
        <div className="dc-library-mobile-detail">
          <Outlet />
        </div>
      </WorkspaceShell>
    );
  }

  const libraryPane = (
    <section className="dc-library-master" aria-label={t.library.title}>
      <header className="dc-library-header">
        <div className="dc-library-heading">
          <h1>{t.library.title}</h1>
          <p className="dc-library-stats">
            {t.library.summary(allClients.length, todayAppointmentsCount)}
          </p>
        </div>
        <Button variant="primary" onPress={() => setNewSheetOpen(true)}>
          {t.library.newClient}
        </Button>
      </header>

      <div className="dc-library-controls">
        <div className="dc-library-toolbar">
          <div className="dc-library-search">
            <Icon name="search" className="dc-icon-sm dc-library-search-icon" />
            <input
              type="search"
              autoCorrect="off"
              spellCheck={false}
              className="dc-input dc-library-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.library.searchPlaceholder}
              aria-label={t.library.searchLabel}
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="dc-library-search-clear"
                aria-label={t.library.clearSearch}
                onClick={() => setQuery('')}
              >
                <Icon name="x" className="dc-icon-sm" />
              </button>
            ) : null}
          </div>

          <div className="dc-view-switch" role="group" aria-label={t.library.viewSwitchLabel}>
            <button
              type="button"
              className="dc-view-switch-btn"
              aria-pressed={viewMode === 'raft'}
              onClick={() => handleSelectViewMode('raft')}
            >
              <Icon name="grid" className="dc-icon-sm" />
              <span>{t.library.viewShelf}</span>
            </button>
            <button
              type="button"
              className="dc-view-switch-btn"
              aria-pressed={viewMode === 'lista'}
              onClick={() => handleSelectViewMode('lista')}
            >
              <Icon name="list" className="dc-icon-sm" />
              <span>{t.library.viewList}</span>
            </button>
          </div>
        </div>

        <div className="dc-library-filters" role="group" aria-label={t.library.filterStatusLabel}>
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="dc-filter-chip"
              data-status={opt.value === 'toate' ? undefined : opt.value}
              aria-pressed={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
            >
              {opt.value !== 'toate' ? <span className="dc-status-dot" aria-hidden="true" /> : null}
              <span>{opt.label}</span>
            </button>
          ))}
          <button
            type="button"
            className="dc-filter-chip"
            aria-pressed={supervisionOnly}
            title={t.supervision.filterActive}
            onClick={() => setSupervisionOnly((v) => !v)}
          >
            <Icon name="flag" className="dc-icon-sm" />
            <span>{t.supervision.filterLabel}</span>
          </button>
        </div>
      </div>

      {allClients.length === 0 ? (
        <div className="dc-library-empty dc-page-card">
          <Icon name="library" className="dc-icon-lg dc-library-empty-icon" />
          <h2>{t.library.emptyTitle}</h2>
          <p className="muted">{t.library.emptyDescription}</p>
          <Button variant="secondary" onPress={() => setNewSheetOpen(true)}>
            {t.library.emptyCta}
          </Button>
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="dc-library-empty dc-page-card">
          <Icon name="search" className="dc-icon-lg dc-library-empty-icon" />
          <h2>{t.library.emptyFilteredTitle}</h2>
          <p className="muted">{t.library.emptyFilteredDescription}</p>
          <Button variant="secondary" onPress={handleResetFilters}>
            {t.library.resetFilters}
          </Button>
        </div>
      ) : viewMode === 'raft' ? (
        <BinderShelf
          clients={filteredClients}
          sessionCounts={sessionCounts}
          selectedClientId={clientId}
        />
      ) : (
        <ClientTable
          clients={filteredClients}
          sessionCounts={sessionCounts}
          selectedClientId={clientId}
          onTogglePin={handleTogglePin}
        />
      )}
    </section>
  );

  return (
    <WorkspaceShell>
      {isDesktop ? (
        <div className="dc-library-split">
          {libraryPane}
          <aside className="dc-library-detail" aria-label={t.dossier.title}>
            {clientId ? (
              <Outlet />
            ) : (
              <div className="dc-library-empty-detail dc-page-card">
                <Icon name="library" className="dc-icon-lg dc-library-empty-icon" />
                <p className="muted">{t.library.selectDossierPrompt}</p>
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="dc-library-single">{libraryPane}</div>
      )}

      <NewClientSheet
        isOpen={newSheetOpen}
        onOpenChange={setNewSheetOpen}
        onCreated={(id) => {
          void navigate(`/biblioteca/${id}`);
        }}
      />
    </WorkspaceShell>
  );
}
