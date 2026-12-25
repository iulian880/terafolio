import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type AppointmentData,
  type ClientData,
  type SessionData,
} from '@terafolio/shared';
import { api } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectClients, useEntities, type ClientRecord } from '../../local/entities';
import * as numbering from '../../local/numbering';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { LibraryScreen } from './LibraryScreen';
import {
  countSessionsByClient,
  moveVisible,
  orderClients,
  practiceIndex,
  matchesFilters,
  clearFilters,
  filterAndSortClients,
  LIBRARY_VIEW_STORAGE_KEY,
  normalizeSearch,
  readLibraryViewMode,
  writeLibraryViewMode,
} from './library-utils';

function mockMatchMedia(matchesDesktop: boolean) {
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('1024') ? matchesDesktop : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn((_event: string, cb: () => void) => {
        listeners.add(cb);
      }),
      removeEventListener: vi.fn((_event: string, cb: () => void) => {
        listeners.delete(cb);
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  return (desktop: boolean) => {
    matchesDesktop = desktop;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
}

function makeClientData(overrides: Partial<ClientData> = {}): ClientData {
  return {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-04-01',
    fee: 250,
    ...overrides,
  };
}

function seedClient(overrides: Partial<ClientData> = {}, id = uuid7()): ClientRecord {
  return useEntities.getState().create('client', id, makeClientData(overrides));
}

function seedSession(clientId: string, overrides: Partial<SessionData> = {}) {
  return useEntities.getState().create('session', uuid7(), {
    clientId,
    protocolNo: 1,
    protocolProvisional: false,
    sessionNo: 1,
    date: '2026-04-02',
    durationMin: 50,
    therapistName: 'Ioana Pop',
    clientLabel: '#001 · AM',
    q1: 'Notă ședință',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    status: 'in_lucru',
    finalizedAt: null,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 250,
    appointmentId: null,
    ...overrides,
  });
}

function seedAppointment(clientId: string, overrides: Partial<AppointmentData> = {}) {
  return useEntities.getState().create('appointment', uuid7(), {
    clientId,
    date: numbering.todayIsoDate(),
    startTime: '10:00',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'programata',
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
    ...overrides,
  });
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-probe">{location.pathname}</output>;
}

function DetailOutletStub() {
  const location = useLocation();
  return (
    <div data-testid="dossier-outlet">
      <span>Detaliu dosar: {location.pathname}</span>
    </div>
  );
}

function renderLibrary(initialEntries: string[] = ['/biblioteca']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <LocationProbe />
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca" element={<LibraryScreen />}>
          <Route path=":clientId" element={<DetailOutletStub />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('library-utils', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes Romanian diacritics and case for tolerant search', () => {
    expect(normalizeSearch('Ședință Anxietate Țară Început')).toBe(
      'sedinta anxietate tara inceput',
    );
    expect(normalizeSearch('  AM  ')).toBe('am');
  });

  it('resolves default view mode based on desktop threshold and persisted preference', () => {
    expect(readLibraryViewMode(true, 0)).toBe('raft');
    expect(readLibraryViewMode(true, 40)).toBe('raft');
    expect(readLibraryViewMode(true, 41)).toBe('lista');
    expect(readLibraryViewMode(false, 50)).toBe('raft');

    writeLibraryViewMode('lista');
    expect(localStorage.getItem(LIBRARY_VIEW_STORAGE_KEY)).toBe('lista');
    expect(readLibraryViewMode(true, 3)).toBe('lista');
    expect(readLibraryViewMode(false, 3)).toBe('lista');

    localStorage.setItem(LIBRARY_VIEW_STORAGE_KEY, 'invalid-mode');
    expect(readLibraryViewMode(true, 5)).toBe('raft');
    expect(readLibraryViewMode(true, 45)).toBe('lista');
  });

  it('sorts pinned first, then activ < pauza < incheiat, then number ASC, then id ASC', async () => {
    await vault.unlock({ userId: 'u-utils', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    try {
      const cClosed = seedClient({ number: 1, code: 'CL', status: 'incheiat', pinned: false });
      const cPaused = seedClient({ number: 2, code: 'PA', status: 'pauza', pinned: false });
      const cActive2 = seedClient({ number: 4, code: 'A2', status: 'activ', pinned: false });
      const cActive1 = seedClient({ number: 3, code: 'A1', status: 'activ', pinned: false });
      const cPinnedClosed = seedClient({
        number: 5,
        code: 'PC',
        status: 'incheiat',
        pinned: true,
      });
      const cPinnedActive = seedClient({
        number: 6,
        code: 'PN',
        status: 'activ',
        pinned: true,
      });

      const sorted = filterAndSortClients(
        [cClosed, cPaused, cActive2, cActive1, cPinnedClosed, cPinnedActive],
        '',
        'toate',
      );
      expect(sorted.map((c) => c.data.code)).toEqual(['PN', 'PC', 'A1', 'A2', 'PA', 'CL']);

      const counts = countSessionsByClient([
        seedSession(cActive1.id, { sessionNo: 1, protocolNo: 1 }),
        seedSession(cActive1.id, { sessionNo: 2, protocolNo: 2 }),
        seedSession(cPaused.id, { sessionNo: 1, protocolNo: 3 }),
      ]);
      expect(counts.get(cActive1.id)).toBe(2);
      expect(counts.get(cPaused.id)).toBe(1);
      expect(counts.get(cClosed.id)).toBeUndefined();
    } finally {
      await vault.lock();
      await wipeLocal();
    }
  });
});

describe('LibraryScreen & Biblioteca de clienți', () => {
  let nextCounter: number;
  beforeEach(async () => {
    localStorage.clear();
    clearToasts();
    mockMatchMedia(true);
    await vault.unlock({
      userId: 'therapist-1',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useEntities.getState().put('profile', PROFILE_ID, {
      ...PROFILE_DEFAULTS,
      defaultFee: 275,
    });
    nextCounter = 1;
    vi.spyOn(api, 'post').mockImplementation(async (path: string) => {
      if (path === '/counters/client/next') {
        return { value: nextCounter++ };
      }
      throw new Error(`Unexpected API call in test: ${path}`);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearToasts();
    await vault.lock();
    await wipeLocal();
  });

  it('creates a client via NewClientSheet with profile defaultFee, uppercase code, #001, navigates, and guards double-submit', async () => {
    const user = userEvent.setup();
    renderLibrary();

    expect(screen.getByText('0 dosare')).toBeVisible();
    expect(document.querySelector('[style]')).toBeNull();

    await user.click(screen.getByRole('button', { name: t.library.newClient }));

    const dialog = await screen.findByRole('dialog', { name: t.library.newClientTitle });
    expect(dialog).toBeVisible();
    expect(document.querySelector('[style]')).toBeNull();

    // Fee pre-filled from profile.defaultFee (275)
    const feeInput = within(dialog).getByLabelText(t.dossier.fields.fee) as HTMLInputElement;
    expect(feeInput.value).toBe('275');

    // Type lowercase code -> auto-uppercased
    const codeInput = within(dialog).getByLabelText(t.dossier.fields.code) as HTMLInputElement;
    await user.type(codeInput, 'am');
    expect(codeInput.value).toBe('AM');
    await user.type(within(dialog).getByLabelText(t.dossier.fields.displayName), 'Ștefania Pop');

    await user.click(within(dialog).getByText('Motivul prezentării și observații'));
    const reasonInput = within(dialog).getByLabelText(t.dossier.fields.reason);
    await user.type(reasonInput, 'Anxietate socială');

    // Delay createClientRecord slightly to test double-submit protection
    let resolveCreate: ((id: string) => void) | undefined;
    const origCreate = numbering.createClientRecord;
    const createSpy = vi.spyOn(numbering, 'createClientRecord').mockImplementation(
      (input) =>
        new Promise<string>((resolve) => {
          resolveCreate = () => {
            void origCreate(input).then(resolve);
          };
        }),
    );

    const submitBtn = within(dialog).getByRole('button', { name: t.library.createSubmit });
    await user.click(submitBtn);
    await user.click(submitBtn);
    expect(createSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreate?.('');
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    const createdClients = selectClients(useEntities.getState());
    expect(createdClients).toHaveLength(1);
    expect(screen.getByText(t.library.createdToast)).toBeVisible();
    const created = createdClients[0];
    expect(created?.data.code).toBe('AM');
    expect(created?.data.number).toBe(1);
    expect(created?.data.fee).toBe(275);
    expect(created?.data.reason).toBe('Anxietate socială');

    // The number remains searchable, but only the name and code appear on the folder.
    expect(screen.getByText('1 dosar')).toBeVisible();
    expect(screen.queryByText('Dosar #001')).toBeNull();
    expect(screen.getByText('Ștefania Pop')).toBeVisible();
    expect(filterAndSortClients(created ? [created] : [], 'stefania', 'toate')).toHaveLength(1);
    expect(screen.getByText('AM')).toBeVisible();
    expect(screen.getByTestId('location-probe')).toHaveTextContent(`/biblioteca/${created?.id}`);
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('keeps the form open if sync adds a paused dossier while reserving the number', async () => {
    const user = userEvent.setup();
    vi.mocked(api.post).mockImplementationOnce(async () => {
      await Promise.resolve();
      seedClient({ code: 'PP', status: 'pauza' });
      return { value: 2 };
    });
    renderLibrary();
    await user.click(screen.getByRole('button', { name: t.library.newClient }));
    const dialog = await screen.findByRole('dialog', { name: t.library.newClientTitle });
    const code = within(dialog).getByLabelText(t.dossier.fields.code);
    await user.type(code, 'pp');
    await user.click(within(dialog).getByRole('button', { name: t.library.createSubmit }));

    expect(await within(dialog).findByText(t.library.codeDuplicateError)).toBeVisible();
    expect(code).toBeEnabled();
    expect(code).toHaveValue('PP');
    expect(selectClients(useEntities.getState())).toHaveLength(1);
    expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/biblioteca$/);
  });

  it('rejects duplicate code among open dossiers (activ and pauza) but allows reusing code from incheiat dossier', async () => {
    const user = userEvent.setup();
    seedClient({ number: 1, code: 'AA', status: 'activ' });
    seedClient({ number: 2, code: 'PP', status: 'pauza' });
    seedClient({ number: 3, code: 'CC', status: 'incheiat' });
    nextCounter = 4;

    renderLibrary();
    await user.click(screen.getByRole('button', { name: t.library.newClient }));
    const dialog = await screen.findByRole('dialog', { name: t.library.newClientTitle });
    const codeInput = within(dialog).getByLabelText(t.dossier.fields.code);
    const submitBtn = within(dialog).getByRole('button', { name: t.library.createSubmit });

    // Empty code -> validation error
    await user.click(submitBtn);
    expect(within(dialog).getByText(t.library.codeInvalidError)).toBeVisible();

    // Duplicate of activ dossier -> rejected
    await user.type(codeInput, 'aa');
    await user.click(submitBtn);
    expect(within(dialog).getByText(t.library.codeDuplicateError)).toBeVisible();
    expect(selectClients(useEntities.getState())).toHaveLength(3);

    // Duplicate of pauza dossier -> rejected
    await user.clear(codeInput);
    await user.type(codeInput, 'pp');
    await user.click(submitBtn);
    expect(within(dialog).getByText(t.library.codeDuplicateError)).toBeVisible();
    expect(selectClients(useEntities.getState())).toHaveLength(3);

    // Reuse code from incheiat dossier -> allowed!
    await user.clear(codeInput);
    await user.type(codeInput, 'cc');
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(selectClients(useEntities.getState())).toHaveLength(4);
  });

  it('persists Mod Raft <-> Mod Listă in localStorage without storing client data, and auto-defaults to Mod Listă on desktop with >40 clients', async () => {
    const user = userEvent.setup();

    // 40 clients on desktop with no preference -> defaults to Mod Raft
    for (let i = 1; i <= 40; i += 1) {
      seedClient({ number: i, code: `C${String(i).padStart(2, '0')}` });
    }
    const { unmount } = renderLibrary();
    const shelfBtn = screen.getByRole('button', { name: t.library.viewShelf });
    const listBtn = screen.getByRole('button', { name: t.library.viewList });
    expect(shelfBtn).toHaveAttribute('aria-pressed', 'true');
    expect(listBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('table')).toBeNull();
    unmount();

    // 41st client on desktop with no preference -> auto-defaults to Mod Listă
    seedClient({ number: 41, code: 'C41', reason: 'Secret-Client-Reason' });
    const second = renderLibrary();
    expect(screen.getByRole('button', { name: t.library.viewList })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('table')).toBeVisible();
    expect(document.querySelector('[style]')).toBeNull();

    // Toggle back to Mod Raft -> persisted in localStorage['terafolio.library.view']
    await user.click(screen.getByRole('button', { name: t.library.viewShelf }));
    expect(localStorage.getItem(LIBRARY_VIEW_STORAGE_KEY)).toBe('raft');
    expect(screen.queryByRole('table')).toBeNull();

    // Ensure no client data leaked to localStorage
    const allStorageValues = Object.keys(localStorage)
      .map((k) => `${k}:${localStorage.getItem(k)}`)
      .join('|');
    expect(allStorageValues).not.toContain('Secret-Client-Reason');
    expect(allStorageValues).not.toContain('C41');

    second.unmount();

    // Remount honors persisted 'raft' even with 41 clients on desktop
    renderLibrary();
    expect(screen.getByRole('button', { name: t.library.viewShelf })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('filters live by code, reason with/without diacritics, dossier number, and status chips', async () => {
    const user = userEvent.setup();
    seedClient({
      number: 1,
      code: 'AM',
      status: 'activ',
      reason: 'Anxietate și atacuri de panică',
    });
    seedClient({
      number: 2,
      code: 'BR',
      status: 'pauza',
      reason: 'Burnout profesional',
    });
    seedClient({
      number: 3,
      code: 'IN',
      status: 'incheiat',
      reason: 'Terapie încheiată cu succes',
    });

    renderLibrary();
    const search = screen.getByRole('searchbox', { name: t.library.searchLabel });

    expect(search).toHaveAttribute('autocomplete', 'off');
    expect(search).toHaveAttribute('autocorrect', 'off');
    expect(search).toHaveAttribute('spellcheck', 'false');
    // Search by code
    await user.type(search, 'am');
    expect(screen.getByText('AM')).toBeVisible();
    expect(screen.getByTestId('binder-shelf')).not.toHaveTextContent('Anxietate');
    expect(screen.queryByText('BR')).toBeNull();
    expect(screen.queryByText('IN')).toBeNull();

    // Clear search button
    await user.click(screen.getByRole('button', { name: t.library.clearSearch }));
    expect(search).toHaveFocus();
    expect(screen.getByText('BR')).toBeVisible();

    // Search without diacritics matching diacritic text ("panica" -> "panică", "incheiata" -> "încheiată")
    await user.type(search, 'panica');
    expect(screen.getByText('AM')).toBeVisible();
    expect(screen.queryByText('BR')).toBeNull();

    await user.clear(search);
    await user.type(search, 'încheiată');
    expect(screen.getByText('IN')).toBeVisible();
    expect(screen.queryByText('AM')).toBeNull();

    // Search by dossier number #002
    await user.clear(search);
    await user.type(search, '#002');
    expect(screen.getByText('BR')).toBeVisible();
    expect(screen.queryByText('AM')).toBeNull();

    // Clear and filter by status chips
    await user.clear(search);
    const filterGroup = screen.getByRole('group', { name: t.library.filterStatusLabel });
    await user.click(within(filterGroup).getByRole('button', { name: t.library.status.pauza }));
    expect(screen.getByText('BR')).toBeVisible();
    expect(screen.queryByText('AM')).toBeNull();
    expect(screen.queryByText('IN')).toBeNull();

    await user.click(within(filterGroup).getByRole('button', { name: t.library.status.incheiat }));
    expect(screen.getByText('IN')).toBeVisible();
    expect(screen.queryByText('BR')).toBeNull();

    // No-results state + reset filters
    await user.type(search, 'inexistent-xyz');
    expect(screen.getByText(t.library.emptyFilteredTitle)).toBeVisible();
    await user.click(screen.getByRole('button', { name: t.library.resetFilters }));
    expect(search).toHaveFocus();
    expect(screen.getByText('AM')).toBeVisible();
    expect(screen.getByText('BR')).toBeVisible();
    expect(screen.getByText('IN')).toBeVisible();
  });

  it('trimite mai departe în protocoale un cuvânt care nu e în niciun dosar', async () => {
    const user = userEvent.setup();
    const ana = seedClient({ code: 'AM' });
    seedSession(ana.id, { q2: 'A visat un tren' });
    renderLibrary();
    await user.type(screen.getByRole('searchbox', { name: t.library.searchLabel }), 'tren');
    await user.click(screen.getByRole('button', { name: 'Caută „tren” în protocoale' }));
    const dialog = screen.getByRole('dialog', { name: t.command.title });
    expect(within(dialog).getByRole('combobox')).toHaveValue('tren');
    expect(within(dialog).getByRole('option')).toHaveTextContent('A visat un tren');
  });

  it('orders pinned dossiers first with blue ribbon indicator and persists Pin toggle in table mode', async () => {
    const user = userEvent.setup();
    const c1 = seedClient({ number: 1, code: 'AA', status: 'activ', pinned: false });
    const c2 = seedClient({ number: 2, code: 'BB', status: 'activ', pinned: true });
    seedSession(c2.id, { sessionNo: 1, protocolNo: 1 });
    seedSession(c2.id, { sessionNo: 2, protocolNo: 2 });

    renderLibrary();

    // In shelf mode, BB (pinned) appears before AA and has pinned indicator
    const shelfLinks = screen
      .getAllByRole('link')
      .filter((el) => el.getAttribute('href')?.startsWith('/biblioteca/'));
    expect(shelfLinks[0]).toHaveTextContent('BB');
    expect(shelfLinks[0]).toHaveTextContent('2 ședințe');
    expect(shelfLinks[0]).toContainElement(screen.getByLabelText(t.library.pinnedBadgeAria));
    expect(shelfLinks[1]).toHaveTextContent('AA');

    // Switch to Listă and toggle Pin on AA
    await user.click(screen.getByRole('button', { name: t.library.viewList }));
    const table = screen.getByRole('table');
    const pinAa = within(table).getByRole('button', { name: `${t.library.pinAction} AA` });
    expect(pinAa).toHaveAttribute('aria-pressed', 'false');

    await user.click(pinAa);
    expect(useEntities.getState().records.get(c1.id)).toMatchObject({
      kind: 'client',
      data: { pinned: true },
    });

    // Now AA is pinned and has number 1 < 2, so AA moves above BB in table!
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('AA');
    expect(rows[1]).toHaveTextContent('BB');
    expect(
      within(table).getByRole('button', { name: `${t.library.unpinAction} AA` }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('formats header count with Romanian pluralization (1 dosar, 2 dosare, 20 de dosare)', () => {
    seedClient({ number: 1, code: 'C1' });
    const first = renderLibrary();
    expect(screen.getByText('1 dosar')).toBeVisible();
    first.unmount();

    seedClient({ number: 2, code: 'C2' });
    const second = renderLibrary();
    expect(screen.getByText('2 dosare')).toBeVisible();
    second.unmount();

    for (let i = 3; i <= 20; i += 1) {
      seedClient({ number: i, code: `D${i}` });
    }
    renderLibrary();
    expect(screen.getByText('20 de dosare')).toBeVisible();
  });

  it('displays Provizoriu badge for offline provisional dossiers in both Mod Raft and Mod Listă', async () => {
    const user = userEvent.setup();
    seedClient({ number: 1, code: 'OF', numberProvisional: true });

    renderLibrary();
    expect(screen.getByText(t.library.provisional)).toBeVisible();

    await user.click(screen.getByRole('button', { name: t.library.viewList }));
    const table = screen.getByRole('table');
    expect(within(table).getByText(t.library.provisional)).toBeVisible();
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('uses the full library until a selection, then splits only on desktop', () => {
    const client = seedClient({ number: 1, code: 'SP' });

    // Keep the entire shelf available before opening a file.
    mockMatchMedia(true);
    const desktopEmpty = renderLibrary(['/biblioteca']);
    expect(screen.queryByRole('complementary', { name: t.dossier.title })).toBeNull();
    expect(screen.getByText('SP')).toBeVisible();
    desktopEmpty.unmount();

    // Desktop with :clientId -> both master library and Outlet visible
    const desktopSplit = renderLibrary([`/biblioteca/${client.id}`]);
    expect(screen.getByText('SP')).toBeVisible();
    expect(screen.getByTestId('dossier-outlet')).toBeVisible();
    expect(screen.getByRole('complementary', { name: t.dossier.title })).toBeVisible();
    expect(screen.getByRole('link', { name: /SP/i })).toHaveAttribute('aria-current', 'page');
    desktopSplit.unmount();

    // Mobile with :clientId -> Outlet full screen, library list hidden
    mockMatchMedia(false);
    renderLibrary([`/biblioteca/${client.id}`]);
    expect(screen.getByTestId('dossier-outlet')).toBeVisible();
    expect(screen.queryByRole('heading', { name: t.library.title })).toBeNull();
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('combines appointment, draft and pin filters and preserves hidden slots in a manual sort', () => {
    const a = seedClient({ code: 'AC', pinned: true, displayName: 'Ana' });
    const b = seedClient({ code: 'BC', displayName: 'Bianca' });
    const today = numbering.todayIsoDate();
    const index = practiceIndex(
      [
        seedAppointment(a.id, { date: today }),
        seedAppointment(b.id, { date: today, startTime: '07:00' }),
        seedAppointment(b.id, { date: today, status: 'anulata' }),
      ],
      [seedSession(a.id, { status: 'in_lucru' })],
      today,
      '09:00',
    );
    expect(index.todayIds.has(b.id)).toBe(true);
    expect(matchesFilters(a, { schedule: 'soon', pinned: true, drafts: true }, index)).toBe(true);
    expect(matchesFilters(b, { ...clearFilters, schedule: 'none' }, index)).toBe(true);
    for (const by of ['name', 'code', 'count', 'next', 'session'] as const)
      expect(orderClients([b, a], by, undefined, index)[0]).toBe(a);
    expect(orderClients([a, b], 'manual', [b.id, a.id], index)[0]).toBe(b);
    expect(moveVisible(['a', 'x', 'b', 'c'], ['a', 'b', 'c'], 'c', 'a')).toEqual([
      'c',
      'x',
      'a',
      'b',
    ]);
    expect(moveVisible(['a', 'b'], ['b'], 'a', 'b')).toBeUndefined();
  });
  it('counts unique clients with a non-cancelled appointment today', () => {
    const c1 = seedClient({ number: 1, code: 'A1' });
    const c2 = seedClient({ number: 2, code: 'B2' });
    const today = numbering.todayIsoDate();
    const otherDay = today === '2026-04-01' ? '2026-04-02' : '2026-04-01';

    // c1 has a valid appointment today (plus a second one today -> still counted once)
    seedAppointment(c1.id, { date: today, startTime: '09:00', status: 'confirmata' });
    seedAppointment(c1.id, { date: today, startTime: '14:00', status: 'programata' });
    // c2 has a cancelled appointment today and a scheduled appointment on another day -> not counted
    seedAppointment(c2.id, { date: today, startTime: '11:00', status: 'anulata' });
    seedAppointment(c2.id, { date: otherDay, startTime: '12:00', status: 'programata' });

    renderLibrary();
    expect(screen.getByText('2 dosare • 1 cu programare azi')).toBeVisible();
  });
});
