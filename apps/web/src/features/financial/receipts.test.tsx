import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, PROFILE_ID, uuid7 } from '@terafolio/shared';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, NetworkError } from '../../api/client';
import { buildReceiptsCsv } from '../../lib/financial';
import { wipeLocal } from '../../local/db';
import { selectProfile, selectReceipts, useEntities } from '../../local/entities';
import { deleteClientCascade, todayIsoDate } from '../../local/numbering';
import { issueReceipt, unusedNumbers } from '../../local/receipts';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { fmtDate } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { FinancialScreen } from './FinancialScreen';

const today = todayIsoDate();
let clientId: string, sessionId: string, next: number;
const receipts = () => selectReceipts(useEntities.getState()).map(({ data }) => data);
const pay = (patch: object) => act(() => useEntities.getState().put('session', sessionId, patch));
const cash = { paymentStatus: 'platita', paymentMethod: 'cash' } as const;
const input = () => ({
  series: 'TF',
  payer: 'Maria',
  purpose: 'Ședință',
  amount: 250,
  sessionId,
});
function anotherPaidSession(): string {
  const id = uuid7();
  const store = useEntities.getState();
  const first = store.records.get(sessionId);
  if (first?.kind === 'session') store.create('session', id, { ...first.data, ...cash });
  return id;
}
const withoutReceipts = () =>
  new Map([...useEntities.getState().records].filter(([, { kind }]) => kind !== 'receipt'));
function open() {
  render(
    <MemoryRouter>
      <FinancialScreen />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe('chitanțele', () => {
  beforeEach(async () => {
    await vault.unlock({
      userId: 'receipts-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    const store = useEntities.getState();
    store.put('profile', PROFILE_ID, {
      therapistName: 'Ioana Pop',
      practiceName: 'Cabinet Pop',
      practiceTaxId: '12345678',
      practiceAddress: 'Cluj-Napoca',
    });
    clientId = uuid7();
    sessionId = uuid7();
    store.create('client', clientId, {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'MP',
      displayName: 'Maria Exemplu',
      startDate: today,
    });
    store.create('session', sessionId, {
      clientId,
      clientLabel: '#001 · MP',
      protocolNo: 4,
      protocolProvisional: false,
      sessionNo: 1,
      date: today,
      therapistName: 'Ioana Pop',
      durationMin: 50,
      supervision: false,
      status: 'finalizata',
      finalizedAt: Date.now(),
      editedAfterFinalizeAt: null,
      revisions: [],
      q1: '',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      paymentAmount: 250,
      paymentStatus: 'neplatita',
      paymentMethod: null,
      appointmentId: null,
    });
    next = 1;
    vi.spyOn(api, 'post').mockImplementation(async () => ({ value: next++ }) as never);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    clearToasts();
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
  });

  it('se emit numai pentru banii primiți cash', () => {
    open();
    const button = () => screen.queryByRole('button', { name: /^Chitanță ·/ });
    expect(button()).toBeNull();
    pay({ paymentStatus: 'platita', paymentMethod: 'card' });
    expect(button()).toBeNull();
    pay(cash);
    expect(button()).toBeVisible();
  });

  it('se emit din ședință, apoi se pot doar anula', async () => {
    pay(cash);
    const user = open();
    await user.click(screen.getByRole('button', { name: /^Chitanță ·/ }));
    expect(screen.getByText('două sute cincizeci de lei, în numerar')).toBeVisible();
    const payer = screen.getByLabelText('Primit de la');
    expect(payer).toHaveValue('Maria Exemplu');
    await user.clear(payer);
    expect(screen.getByRole('button', { name: 'Emite chitanța' })).toBeDisabled();
    await user.type(payer, 'Ion Exemplu');
    await user.click(screen.getByRole('button', { name: 'Emite chitanța' }));
    expect(await screen.findByRole('button', { name: 'Descarcă PDF' })).toBeVisible();
    expect(receipts()).toMatchObject([
      {
        series: 'TF',
        number: 1,
        payer: 'Ion Exemplu',
        amount: 250,
        date: today,
        purpose: 'Ședință de psihoterapie din ' + fmtDate(today),
        issuer: { name: 'Cabinet Pop', taxId: '12345678', cashier: 'Ioana Pop' },
        cancelledOn: null,
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Anulează chitanța' }));
    await user.click(screen.getByRole('button', { name: 'Confirmă anularea' }));
    expect(receipts()).toMatchObject([{ number: 1, cancelledOn: today }]);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Închide' }));
    const register = screen.getByRole('region', { name: 'Chitanțe' });
    expect(within(register).getByText('Anulată')).toBeVisible();
    // The session may get a new one, with the next number.
    await user.click(screen.getByRole('button', { name: /^Chitanță ·/ }));
    await user.click(screen.getByRole('button', { name: 'Emite chitanța' }));
    await screen.findByRole('button', { name: 'Descarcă PDF' });
    expect(receipts().map(({ number }) => number)).toEqual([1, 2]);
  });

  it('cer datele cabinetului și nu inventează un număr fără internet', async () => {
    pay(cash);
    act(() => useEntities.getState().put('profile', PROFILE_ID, { practiceTaxId: '' }));
    const user = open();
    await user.click(screen.getByRole('button', { name: /^Chitanță ·/ }));
    expect(screen.queryByLabelText('Adresa cabinetului')).toBeNull();
    expect(screen.getByRole('button', { name: 'Emite chitanța' })).toBeDisabled();
    await user.type(screen.getByLabelText('CIF'), '123');
    expect(selectProfile(useEntities.getState()).practiceTaxId).toBe('123');
    vi.mocked(api.post).mockRejectedValueOnce(new NetworkError());
    await user.click(screen.getByRole('button', { name: 'Emite chitanța' }));
    expect(await screen.findByText(/Ai nevoie de internet/)).toBeVisible();
    expect(receipts()).toEqual([]);
  });

  it('nu se emit de două ori pentru aceeași plată', async () => {
    pay(cash);
    const twice = await Promise.allSettled([issueReceipt(input()), issueReceipt(input())]);
    expect(twice.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    await expect(issueReceipt(input())).rejects.toThrow('stale');
    expect(receipts()).toHaveLength(1);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('întâi aduc ce a emis celălalt dispozitiv', async () => {
    pay(cash);
    await issueReceipt(input());
    const [other] = receipts();
    if (!other) throw Error('missing');
    act(() => useEntities.setState({ records: withoutReceipts() }));
    // The other device's receipt arrives with the sync that comes before the number.
    vi.spyOn(saveQueue, 'syncNow').mockImplementation(async () => {
      useEntities.getState().create('receipt', uuid7(), other);
    });
    await expect(issueReceipt(input())).rejects.toThrow('stale');
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('nu repetă un număr după ce serverul a fost restaurat dintr-un backup mai vechi', async () => {
    pay(cash);
    await issueReceipt(input());
    await issueReceipt({ ...input(), sessionId: anotherPaidSession() });
    next = 1;
    vi.mocked(api.post).mockImplementation(async (path, body) => {
      if (path.endsWith('/ensure')) next = (body as { atLeast: number }).atLeast + 1;
      return { value: path.endsWith('/ensure') ? next - 1 : next++ } as never;
    });
    await issueReceipt({ ...input(), sessionId: anotherPaidSession() });
    expect(receipts().map(({ number }) => number)).toEqual([1, 2, 3]);
  });

  it('arată două chitanțe emise în aceeași clipă', async () => {
    pay(cash);
    await issueReceipt(input());
    const [first] = receipts();
    if (!first) throw Error('missing');
    useEntities.getState().create('receipt', uuid7(), { ...first, number: 2 });
    const user = open();
    const register = screen.getByRole('region', { name: 'Chitanțe' });
    expect(within(register).getAllByText(/dublă/)).toHaveLength(2);
    await user.click(within(register).getByRole('button', { name: /TF 0002/ }));
    expect(screen.getByText(/două chitanțe pentru aceeași plată/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Anulează chitanța' }));
    await user.click(screen.getByRole('button', { name: 'Confirmă anularea' }));
    expect(screen.queryByText(/dublă/)).toBeNull();
  });

  it('spun când plata nu mai corespunde', async () => {
    pay(cash);
    await issueReceipt(input());
    pay({ paymentStatus: 'neplatita', paymentMethod: null });
    const user = open();
    await user.click(screen.getByRole('button', { name: /^Chitanța TF 0001/ }));
    expect(screen.getByText(/Plata ședinței s-a schimbat/)).toBeVisible();
  });

  it('rămân după ștergerea dosarului și arată numerele nefolosite', async () => {
    pay(cash);
    next = 3;
    await issueReceipt(input());
    await deleteClientCascade(clientId);
    open();
    const register = screen.getByRole('region', { name: 'Chitanțe' });
    expect(within(register).getByRole('button', { name: /TF 0003/ })).toHaveTextContent('Maria');
    expect(unusedNumbers(selectReceipts(useEntities.getState()))).toEqual([1, 2]);
    expect(within(register).getByText(/Numere nefolosite: 1 și 2/)).toBeVisible();
  });

  it('se exportă pentru contabil, fără formule ascunse în nume', async () => {
    pay(cash);
    await issueReceipt({ ...input(), payer: '=1+1' });
    const csv = buildReceiptsCsv(selectReceipts(useEntities.getState()));
    expect(csv.split('\r\n')[1]).toBe(`TF;1;${today};'=1+1;Ședință;250;Emisă`);
  });
});
