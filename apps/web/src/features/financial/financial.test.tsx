import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7, type SessionData } from '@terafolio/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../../lib/download';
import { wipeLocal } from '../../local/db';
import { selectSession, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { FinancialScreen } from './FinancialScreen';

vi.mock('../../lib/download', () => ({
  downloadBlob: vi.fn(),
}));

vi.mock('../../local/numbering', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../local/numbering')>();
  return {
    ...actual,
    todayIsoDate: () => '2026-12-15',
  };
});

let clientAId: string;
let clientBId: string;

function seedSession(overrides: Partial<SessionData> & { clientId: string; date: string }): string {
  const id = uuid7();
  useEntities.getState().create('session', id, {
    clientLabel: overrides.clientId === clientAId ? '#001 · AM' : '#002 · BP',
    protocolNo: 1,
    protocolProvisional: false,
    sessionNo: 1,
    therapistName: 'Dr. Test',
    durationMin: 50,
    supervision: false,
    status: 'finalizata',
    finalizedAt: Date.now(),
    editedAfterFinalizeAt: null,
    revisions: [],
    q1: 'Text clinic confidential',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    paymentAmount: 250,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    appointmentId: null,
    ...overrides,
  });
  return id;
}

function renderFinancial() {
  render(
    <MemoryRouter initialEntries={['/financiar']}>
      <ToastRegion />
      <Routes>
        <Route path="/financiar" element={<FinancialScreen />} />
        <Route path="/biblioteca/:clientId" element={<h1>Dosar</h1>} />
        <Route path="/protocoale/:sessionId" element={<h1>Protocol</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsArrayBuffer(blob);
  });
}

describe('FinancialScreen', () => {
  beforeEach(async () => {
    await vault.unlock({
      userId: 'financial-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });

    clientAId = uuid7();
    clientBId = uuid7();

    const store = useEntities.getState();
    store.create('client', clientAId, {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'AM',
      startDate: '2026-01-10',
    });
    store.create('client', clientBId, {
      ...CLIENT_DEFAULTS,
      number: 2,
      numberProvisional: false,
      code: 'BP',
      startDate: '2026-02-15',
    });

    vi.mocked(downloadBlob).mockClear();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    clearToasts();
    await vault.lock();
    await wipeLocal();
  });

  it('displays monthly KPIs, method breakdown and has zero inline styles', () => {
    seedSession({
      clientId: clientAId,
      date: '2026-12-03',
      protocolNo: 10,
      paymentAmount: 250,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
    });
    seedSession({
      clientId: clientBId,
      date: '2026-12-08',
      protocolNo: 11,
      paymentAmount: 300,
      paymentStatus: 'platita',
      paymentMethod: 'card',
    });
    seedSession({
      clientId: clientAId,
      date: '2026-12-10',
      protocolNo: 12,
      paymentAmount: 200,
      paymentStatus: 'platita',
      paymentMethod: 'transfer',
    });
    seedSession({
      clientId: clientBId,
      date: '2026-12-12',
      protocolNo: 13,
      paymentAmount: 280,
      paymentStatus: 'neplatita',
      paymentMethod: null,
    });
    seedSession({
      clientId: clientAId,
      date: '2026-12-14',
      protocolNo: 14,
      paymentAmount: 250,
      paymentStatus: 'pro_bono',
      paymentMethod: null,
    });
    // Previous month session should not be in December summary
    seedSession({
      clientId: clientAId,
      date: '2026-11-20',
      protocolNo: 9,
      paymentAmount: 400,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
    });

    renderFinancial();

    expect(screen.getByRole('region', { name: t.financial.title })).toBeVisible();
    expect(screen.getByText('Decembrie 2026')).toBeVisible();

    const kpiSection = document.querySelector('.tf-financial-kpis');
    expect(kpiSection).not.toBeNull();
    expect(within(kpiSection as HTMLElement).getByText('750 RON')).toBeVisible();
    expect(within(kpiSection as HTMLElement).getByText('3 ședințe')).toBeVisible();
    expect(within(kpiSection as HTMLElement).getByText('280 RON')).toBeVisible();
    expect(within(kpiSection as HTMLElement).getByText('250 RON')).toBeVisible();
    expect(within(kpiSection as HTMLElement).getByText('300 RON')).toBeVisible();
    expect(within(kpiSection as HTMLElement).getByText('200 RON')).toBeVisible();

    expect(document.querySelector('[style]')).toBeNull();
  });

  it('navigates between months and offers quick return to current month', async () => {
    seedSession({
      clientId: clientAId,
      date: '2026-12-05',
      protocolNo: 20,
      paymentAmount: 250,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
    });
    seedSession({
      clientId: clientBId,
      date: '2026-11-18',
      protocolNo: 15,
      paymentAmount: 420,
      paymentStatus: 'platita',
      paymentMethod: 'transfer',
    });

    const user = renderFinancial();
    expect(screen.getByText('Decembrie 2026')).toBeVisible();
    expect(screen.queryByRole('button', { name: t.financial.periods.currentMonth })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Luna anterioară' }));
    expect(screen.getByText('Noiembrie 2026')).toBeVisible();
    expect(screen.getByRole('button', { name: t.financial.periods.currentMonth })).toBeVisible();

    const paidCard = document.querySelector('[data-kpi="paid"]') as HTMLElement;
    expect(within(paidCard).getByText('420 RON')).toBeVisible();

    await user.click(screen.getByRole('button', { name: t.financial.periods.currentMonth }));
    expect(screen.getByText('Decembrie 2026')).toBeVisible();
    expect(within(paidCard).getByText('250 RON')).toBeVisible();
  });

  it('filters ledger rows by payment status', async () => {
    seedSession({
      clientId: clientAId,
      date: '2026-12-02',
      protocolNo: 1,
      paymentAmount: 250,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
    });
    seedSession({
      clientId: clientBId,
      date: '2026-12-05',
      protocolNo: 2,
      paymentAmount: 300,
      paymentStatus: 'neplatita',
      paymentMethod: null,
    });
    seedSession({
      clientId: clientAId,
      date: '2026-12-09',
      protocolNo: 3,
      paymentAmount: 250,
      paymentStatus: 'pro_bono',
      paymentMethod: null,
    });

    const user = renderFinancial();
    const filterGroup = screen.getByRole('group', { name: t.financial.filterStatus });

    expect(screen.getByText('02.12.2026')).toBeVisible();
    expect(screen.getByText('05.12.2026')).toBeVisible();
    expect(screen.getByText('09.12.2026')).toBeVisible();

    await user.click(within(filterGroup).getByRole('button', { name: 'Neplătite' }));
    expect(screen.queryByText('02.12.2026')).toBeNull();
    expect(screen.getByText('05.12.2026')).toBeVisible();
    expect(screen.queryByText('09.12.2026')).toBeNull();

    await user.click(within(filterGroup).getByRole('button', { name: 'Pro bono' }));
    expect(screen.queryByText('05.12.2026')).toBeNull();
    expect(screen.getByText('09.12.2026')).toBeVisible();

    await user.click(within(filterGroup).getByRole('button', { name: 'Toate' }));
    expect(screen.getByText('02.12.2026')).toBeVisible();
    expect(screen.getByText('05.12.2026')).toBeVisible();
    expect(screen.getByText('09.12.2026')).toBeVisible();
  });

  it('collects a payment in two taps, updates the totals and can take it back', async () => {
    const unpaidId = seedSession({
      clientId: clientBId,
      date: '2026-12-11',
      protocolNo: 7,
      paymentAmount: 1350,
      paymentStatus: 'neplatita',
      paymentMethod: null,
    });
    const payment = () => {
      const data = selectSession(useEntities.getState(), unpaidId)?.data;
      return [data?.paymentStatus, data?.paymentMethod];
    };

    const user = renderFinancial();
    const paidCard = document.querySelector('[data-kpi="paid"]') as HTMLElement;
    const unpaidCard = document.querySelector('[data-kpi="unpaid"]') as HTMLElement;
    expect(within(unpaidCard).getByText('1.350 RON')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Încasează · Protocol 0007' }));
    const methods = within(screen.getByRole('group', { name: /Protocol 0007/ }));
    expect(methods.getByRole('button', { name: 'Cash' })).toHaveFocus();
    await user.click(methods.getByRole('button', { name: 'Card' }));

    expect(payment()).toEqual(['platita', 'card']);
    expect(within(paidCard).getByText('1.350 RON')).toBeVisible();
    expect(within(unpaidCard).getByText('0 RON')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Încasează/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: t.financial.collect.undo }));
    expect(payment()).toEqual(['neplatita', null]);
    expect(within(unpaidCard).getByText('1.350 RON')).toBeVisible();
  });

  it('corrects status and method from a single list', async () => {
    const id = seedSession({
      clientId: clientAId,
      date: '2026-12-11',
      protocolNo: 8,
      paymentAmount: 200,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
    });
    const user = renderFinancial();
    const state = screen.getByRole('combobox', { name: 'Status plată 11.12.2026 Protocol 0008' });
    expect(state).toHaveDisplayValue('Plătită · Cash');
    await user.selectOptions(state, 'Plătită · Transfer');
    expect(selectSession(useEntities.getState(), id)?.data).toMatchObject({
      paymentStatus: 'platita',
      paymentMethod: 'transfer',
    });
    await user.selectOptions(state, 'Pro bono');
    expect(selectSession(useEntities.getState(), id)?.data).toMatchObject({
      paymentStatus: 'pro_bono',
      paymentMethod: null,
    });
    expect(await screen.findByText(t.financial.toasts.updated)).toBeVisible();
  });

  it('exports anonymized CSV for selected month and for all sessions', async () => {
    seedSession({
      clientId: clientAId,
      date: '2026-12-04',
      protocolNo: 5,
      paymentAmount: 250,
      paymentStatus: 'platita',
      paymentMethod: 'card',
      q1: 'Secret clinic sensibil',
    });
    seedSession({
      clientId: clientBId,
      date: '2026-11-04',
      protocolNo: 4,
      paymentAmount: 200,
      paymentStatus: 'platita',
      paymentMethod: 'cash',
      q2: 'Alte detalii clinice',
    });

    const user = renderFinancial();

    await user.click(screen.getByRole('button', { name: t.financial.exportCsvMonth }));
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const firstCall = vi.mocked(downloadBlob).mock.calls[0];
    if (!firstCall) throw new Error('Expected downloadBlob to be called for month export');
    const [monthBlob, monthFilename] = firstCall;
    expect(monthFilename).toBe('financiar-2026-12.csv');
    expect(monthBlob.type).toBe('text/csv;charset=utf-8');
    const monthBytes = await readBlobBytes(monthBlob);
    // UTF-8 BOM (EF BB BF)
    expect(Array.from(monthBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const monthCsv = new TextDecoder('utf-8').decode(monthBytes);
    expect(monthCsv).toContain('Data;Dosar;Sumă (RON);Status;Metodă');
    expect(monthCsv).toContain('04.12.2026;#001;250;Plătită;Card');
    expect(monthCsv).not.toContain('04.11.2026');
    expect(monthCsv).not.toContain('AM');
    expect(monthCsv).not.toContain('Secret clinic sensibil');

    await user.click(screen.getByRole('button', { name: t.financial.exportCsvAll }));
    expect(downloadBlob).toHaveBeenCalledTimes(2);
    const secondCall = vi.mocked(downloadBlob).mock.calls[1];
    if (!secondCall) throw new Error('Expected downloadBlob to be called for full export');
    const [allBlob, allFilename] = secondCall;
    expect(allFilename).toBe('financiar-complet.csv');
    const allBytes = await readBlobBytes(allBlob);
    expect(Array.from(allBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const allCsv = new TextDecoder('utf-8').decode(allBytes);
    expect(allCsv).toContain('04.12.2026;#001;250;Plătită;Card');
    expect(allCsv).toContain('04.11.2026;#002;200;Plătită;Cash');
    expect(allCsv).not.toContain('BP');
    expect(allCsv).not.toContain('Alte detalii clinice');
  });
});
