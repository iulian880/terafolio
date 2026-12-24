import { searchFor } from '../command/CommandPalette';
import { StartHere } from '../today/StartHere';
import { usePractice } from './usePractice';
import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PROFILE_ID, type ShelfSort } from '@terafolio/shared';
import { pulse } from '../../ui/haptics';
import { LibraryPreferences } from './LibraryPreferences';
import { Outlet, useNavigate, useParams } from 'react-router';
import { selectProfile, useEntities, type ClientRecord } from '../../local/entities';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { markFolder } from '../../shell/route-motion';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { BinderShelf } from './BinderShelf';
import { ClientTable } from './ClientTable';
import {
  clearFilters,
  createClientSearch,
  matchesFilters,
  moveVisible,
  orderClients,
  sortLabels,
  scheduleLabels,
  type Filters,
  filterAndSortClients,
  readLibraryViewMode,
  readStoredLibraryViewMode,
  writeLibraryViewMode,
  type LibraryStatusFilter,
  type LibraryViewMode,
} from './library-utils';
import { NewClientSheet } from './NewClientSheet';
import { ImportClients } from './ImportClients';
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
  const master = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastOpened = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    // Changing the number of columns moves the selected folder to a different row.
    const previous = lastOpened.current;
    lastOpened.current = clientId;
    if (clientId && !isDesktop) {
      document.documentElement.scrollTop = 0;
      return;
    }
    if (!master.current || (!clientId && !previous)) return;
    const selected = clientId
      ? master.current.querySelector<HTMLAnchorElement>('a[aria-current="page"]')
      : Array.from(master.current.querySelectorAll('a')).find(
          (link) => link.pathname === '/biblioteca/' + previous,
        );
    if (clientId) {
      if (!previous) document.documentElement.scrollTop = 0;
      if (selected) {
        const pane = master.current.getBoundingClientRect();
        const rect = selected.getBoundingClientRect();
        if (rect.top < pane.top + 32 || rect.bottom > pane.bottom - 12) {
          master.current.scrollTop += rect.top - pane.top - pane.height / 2 + rect.height / 2;
        }
      }
    } else {
      markFolder(selected);
      (selected ?? search.current)?.focus();
    }
  }, [clientId, isDesktop]);

  const { records, clients: allClients, today, index } = usePractice();
  const { shelfOrder, shelfSort: sort = 'standard' } = selectProfile({ records });
  const sessionCounts = index.counts;
  const todayAppointmentsCount = useMemo(
    () => allClients.filter((c) => index.todayIds.has(c.id)).length,
    [allClients, index],
  );
  const [filters, setFilters] = useState<Filters>(clearFilters);
  const [preferences, setPreferences] = useState(false);
  const customFilters = filters.schedule !== 'all' || filters.pinned || filters.drafts;

  const [userViewMode, setUserViewMode] = useState<LibraryViewMode | null>(
    readStoredLibraryViewMode,
  );
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<LibraryStatusFilter>('toate');
  const [supervisionOnly, setSupervisionOnly] = useState(false);
  const [newSheetOpen, setNewSheetOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const viewMode = useMemo(
    () => userViewMode ?? readLibraryViewMode(isDesktop, allClients.length),
    [userViewMode, isDesktop, allClients.length],
  );

  const ordered = useMemo(
    () => orderClients(filterAndSortClients(allClients, '', 'toate'), sort, shelfOrder, index),
    [allClients, sort, shelfOrder, index],
  );
  const [searchClients] = useState(createClientSearch);
  const deferredQuery = useDeferredValue(query);
  const filteredClients = useMemo(() => {
    const matches = searchClients(ordered, deferredQuery, statusFilter, supervisionOnly);
    return customFilters ? matches.filter((c) => matchesFilters(c, filters, index)) : matches;
  }, [
    ordered,
    searchClients,
    deferredQuery,
    statusFilter,
    supervisionOnly,
    customFilters,
    filters,
    index,
  ]);
  const move = useCallback(
    (from: string, to: string) => {
      const shelfOrder = moveVisible(
        ordered.map((c) => c.id),
        filteredClients.map((c) => c.id),
        from,
        to,
      );
      if (!shelfOrder) return;
      useEntities.getState().put('profile', PROFILE_ID, { shelfOrder, shelfSort: 'manual' });
      pulse();
    },
    [ordered, filteredClients],
  );
  function applyPreferences(next: ShelfSort, options: Filters) {
    if (next !== sort) useEntities.getState().put('profile', PROFILE_ID, { shelfSort: next });
    setFilters(options);
    setPreferences(false);
    pulse();
  }

  const handleSelectViewMode = (mode: LibraryViewMode) => {
    if (mode !== viewMode) pulse();
    setUserViewMode(mode);
    writeLibraryViewMode(mode);
  };

  const handleTogglePin = useCallback((client: ClientRecord) => {
    pulse();
    useEntities.getState().put('client', client.id, { pinned: !client.data.pinned });
  }, []);

  const handleResetFilters = () => {
    setQuery('');
    setStatusFilter('toate');
    setSupervisionOnly(false);
    setFilters(clearFilters);
    search.current?.focus();
  };

  const libraryPane = (
    <section ref={master} className="tf-library-master" aria-label={t.library.title}>
      <header className="tf-library-header">
        <div className="tf-library-heading">
          <h1>{t.library.title}</h1>
          <p className="tf-library-stats">
            {t.library.summary(allClients.length, todayAppointmentsCount)}
          </p>
        </div>
        <button
          type="button"
          className="tf-btn tf-btn-secondary tf-btn-md tf-import-button"
          aria-label="Importă dosare"
          title="Importă dosare din Excel sau CSV"
          onClick={() => setImportOpen(true)}
        >
          <Icon name="upload" /> <span>Importă</span>
        </button>
        <Button
          variant="primary"
          className="tf-create-client"
          aria-label={t.library.newClient}
          onPress={() => setNewSheetOpen(true)}
        >
          <Icon name="plus" /> {t.library.newClientTitle}
        </Button>
      </header>

      {allClients.length > 0 && (
        <div className="tf-library-controls">
          <div className="tf-library-toolbar">
            <div className="tf-library-search">
              <Icon name="search" className="tf-icon-sm tf-library-search-icon" />
              <input
                type="search"
                ref={search}
                autoCorrect="off"
                spellCheck={false}
                className="tf-input tf-library-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.library.searchPlaceholder}
                aria-label={t.library.searchLabel}
                autoComplete="off"
              />
              {query ? (
                <button
                  type="button"
                  className="tf-library-search-clear"
                  aria-label={t.library.clearSearch}
                  onClick={() => {
                    setQuery('');
                    search.current?.focus();
                  }}
                >
                  <Icon name="x" className="tf-icon-sm" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              className="tf-tune"
              data-active={customFilters || sort !== 'standard'}
              aria-label="Sortare și filtre"
              title="Sortare și filtre"
              aria-haspopup="dialog"
              onClick={() => setPreferences(true)}
            >
              <Icon name="tune" />
              <span>Sortare și filtre</span>
            </button>
            <div
              className="segments tf-view-switch"
              data-glide="library"
              role="group"
              aria-label={t.library.viewSwitchLabel}
            >
              <button
                type="button"
                aria-label={t.library.viewShelf}
                title={t.library.viewShelf}
                aria-pressed={viewMode === 'raft'}
                onClick={() => handleSelectViewMode('raft')}
              >
                <Icon name="grid" className="tf-icon-sm" />
                <span>{t.library.viewShelf}</span>
              </button>
              <button
                type="button"
                aria-label={t.library.viewList}
                title={t.library.viewList}
                aria-pressed={viewMode === 'lista'}
                onClick={() => handleSelectViewMode('lista')}
              >
                <Icon name="list" className="tf-icon-sm" />
                <span>{t.library.viewList}</span>
              </button>
            </div>
          </div>

          <div className="tf-library-filters" role="group" aria-label={t.library.filterStatusLabel}>
            {STATUS_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="tf-filter-chip"
                data-status={opt.value === 'toate' ? undefined : opt.value}
                aria-pressed={statusFilter === opt.value}
                onClick={() => {
                  pulse();
                  setStatusFilter(opt.value);
                }}
              >
                {opt.value !== 'toate' ? (
                  <span className="tf-status-dot" aria-hidden="true" />
                ) : null}
                <span>{opt.label}</span>
              </button>
            ))}
            <button
              type="button"
              className="tf-filter-chip"
              aria-label={t.supervision.filterLabel}
              aria-pressed={supervisionOnly}
              title={t.supervision.filterActive}
              onClick={() => {
                pulse();
                setSupervisionOnly((v) => !v);
              }}
            >
              <Icon name="flag" className="tf-icon-sm" />
              <span>{t.supervision.filterLabel}</span>
            </button>
          </div>
          {(customFilters || (sort !== 'standard' && sort !== 'manual')) && (
            <div className="tf-library-applied">
              <button type="button" onClick={() => setPreferences(true)}>
                {[
                  sort !== 'standard' && sortLabels[sort],
                  filters.schedule !== 'all' && scheduleLabels[filters.schedule],
                  filters.drafts && 'În lucru',
                  filters.pinned && 'Marcate',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </button>
              <button
                type="button"
                aria-label="Elimină sortarea și filtrele suplimentare"
                onClick={() => applyPreferences('standard', clearFilters)}
              >
                <Icon name="x" className="tf-icon-sm" />
              </button>
            </div>
          )}
        </div>
      )}
      {allClients.length > 0 && (
        <span className="sr-only" role="status">
          {t.library.resultCount(filteredClients.length)}
        </span>
      )}

      {allClients.length === 0 ? (
        <div className="tf-library-empty tf-library-welcome">
          <div className="tf-shelf tf-shelf-intro" aria-hidden="true">
            <div className="tf-binder tf-sample-folder">
              <span className="tf-binder-tab" />
              <Icon name="library" className="tf-icon-lg" />
            </div>
          </div>
          <h2>{t.library.emptyTitle}</h2>
          <p className="muted">{t.library.emptyDescription}</p>
          <StartHere start={() => setNewSheetOpen(true)} />
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="tf-library-empty tf-page-card">
          <Icon name="search" className="tf-icon-lg tf-library-empty-icon" />
          <h2>{t.library.emptyFilteredTitle}</h2>
          <p className="muted">{t.library.emptyFilteredDescription}</p>
          {query.trim().length > 2 && (
            <Button variant="primary" onPress={() => searchFor(query.trim())}>
              Caută „{query.trim()}” în protocoale
            </Button>
          )}
          <Button variant="secondary" onPress={handleResetFilters}>
            {t.library.resetFilters}
          </Button>
        </div>
      ) : viewMode === 'raft' ? (
        <BinderShelf
          move={move}
          next={index.next}
          today={today}
          showNext={sort === 'next' || filters.schedule === 'soon'}
          drafts={index.drafts}
          clients={filteredClients}
          sessionCounts={sessionCounts}
          selectedClientId={clientId}
        />
      ) : (
        <ClientTable
          next={index.next}
          today={today}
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
      <div className={isDesktop && clientId ? 'tf-library-split' : 'tf-library-single'}>
        {(isDesktop || !clientId) && libraryPane}
        {clientId && (
          <aside
            key={clientId}
            className={isDesktop ? 'tf-library-detail' : 'tf-library-mobile-detail'}
            aria-label={t.dossier.title}
          >
            <Outlet />
          </aside>
        )}
      </div>

      {importOpen && (
        <ImportClients
          close={() => setImportOpen(false)}
          done={() => {
            setImportOpen(false);
            handleResetFilters();
          }}
        />
      )}
      <NewClientSheet
        isOpen={newSheetOpen}
        onOpenChange={setNewSheetOpen}
        onCreated={(id) => {
          void navigate(`/biblioteca/${id}`);
        }}
      />
      {preferences && (
        <LibraryPreferences
          sort={sort}
          filters={filters}
          onClose={() => setPreferences(false)}
          apply={applyPreferences}
        />
      )}
    </WorkspaceShell>
  );
}
