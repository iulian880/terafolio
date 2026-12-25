import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeServer } from '../../../test/fake-server';
import { SyncEngine } from '../../sync/engine';
import { api } from '../../api/client';
import { localDb, wipeLocal } from '../../local/db';
import { selectSession, selectSessionsForClient, useEntities } from '../../local/entities';
import { createSessionRecord } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { fmtDate, t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { ProtocolScreen } from './ProtocolScreen';
import { diffText } from './text-diff';

import { buildProtocolPdf } from '../../pdf/protocol-pdf';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
vi.mock('../../pdf/protocol-pdf', () => ({ buildProtocolPdf: vi.fn() }));
vi.mock('../../lib/share-or-download', () => ({ shareOrDownloadPdf: vi.fn() }));

const clientId = uuid7();
let id: string;
const p = t.protocol;
const session = () => selectSession(useEntities.getState(), id);
function open() {
  render(
    <MemoryRouter initialEntries={['/protocoale/' + id]}>
      <ToastRegion />
      <Routes>
        <Route path="/protocoale/:sessionId" element={<ProtocolScreen />} />
        <Route path={'/biblioteca/' + clientId} element={<h1>Dosar</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
/** Everything rarer than writing lives behind one button in the session bar. */
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: p.menu }));
  return within(screen.getByRole('dialog', { name: p.menu }));
}
async function tool(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click((await openMenu(user)).getByRole('button', { name }));
}
const back = () => screen.getByRole('link', { name: p.backToDossier });
function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
beforeEach(async () => {
  await vault.unlock({
    userId: 'protocol-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  useEntities.getState().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-03-01',
  });
  vi.spyOn(api, 'post').mockResolvedValueOnce({ value: 1 }).mockResolvedValue({ value: 2 });
  id = await createSessionRecord(clientId, { date: '2026-03-01' });
  vi.mocked(api.post).mockClear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});
it('shows the ACCPI form and persists every answer encrypted', async () => {
  open();
  expect(screen.getByRole('heading', { name: 'PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ' })).toBeVisible();
  for (const text of [
    'PROTOCOL Nr.',
    p.documentSubtitle(50),
    'Data',
    'Psihoterapeut',
    'ID client',
    'Ședința nr.',
  ])
    expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByLabelText(p.numberLabel)).toHaveValue('0001');
  expect(screen.getByLabelText(p.meta.clientId)).toHaveValue('#001 · AM');
  expect(screen.getByLabelText(p.meta.sessionNo)).toHaveValue('1');
  expect(document.querySelectorAll('.tf-accpi-meta > *')).toHaveLength(4);
  for (const [key, label] of Object.entries(p.questions)) {
    expect(screen.getByLabelText(label).closest('.tf-autogrow-ruled')).toBeTruthy();
    edit(label, key);
  }
  expect(document.querySelector('[style]')).toBeNull();
  const data = { q1: 'q1', q2: 'q2', q3: 'q3', q4: 'q4', q5: 'q5' };
  expect(session()?.data).toMatchObject(data);
  await act(async () => saveQueue.flush());
  const row = await localDb.records.get(id);
  if (!row?.env) throw Error('Missing encrypted protocol');
  expect(await vault.decrypt(id, row.env)).toMatchObject({ data });
});
it('retains a header-only draft without changing its allocated numbers or client', async () => {
  const user = open();
  edit(p.numberLabel, 'A-042');
  edit(p.meta.clientId, 'Cod extern');
  edit(p.meta.sessionNo, '07');
  await user.click(back());
  expect(await screen.findByText('Dosar')).toBeVisible();
  const row = await localDb.records.get(id);
  if (!row?.env) throw Error('Missing encrypted protocol');
  expect(await vault.decrypt(id, row.env)).toMatchObject({
    data: {
      protocolLabel: 'A-042',
      formClientId: 'Cod extern',
      sessionLabel: '07',
      protocolNo: 1,
      sessionNo: 1,
      clientId,
      headerEdited: true,
    },
  });
});
it('ends the session once, with its payment, and returns to the dossier', async () => {
  const user = open();
  await user.click(screen.getByRole('button', { name: 'Încheie ședința' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Încheie ședința' }));
  await user.click(dialog.getByRole('button', { name: t.financial.status.platita }));
  await user.click(dialog.getByRole('button', { name: t.financial.methods.card }));
  await user.dblClick(dialog.getByRole('button', { name: 'Încheie și revino la dosar' }));
  expect(await screen.findByText('Dosar')).toBeVisible();
  expect(session()?.data).toMatchObject({
    status: 'finalizata',
    paymentStatus: 'platita',
    paymentMethod: 'card',
  });
  expect(session()?.data.finalizedAt).toEqual(expect.any(Number));
  expect(selectSessionsForClient(useEntities.getState(), clientId)).toHaveLength(1);
  expect(api.post).not.toHaveBeenCalled();
});
it.each(['empty', 'text', 'finalized', 'conflict'])('closes a %s session safely', async (kind) => {
  const store = useEntities.getState();
  if (kind === 'text') store.put('session', id, { q2: 'Notă' });
  if (kind === 'finalized') store.put('session', id, { status: 'finalizata' });
  const record = session();
  if (kind === 'conflict' && record)
    store.hydrate([
      ...store.records.values(),
      {
        ...record,
        conflicts: [{ field: 'q1', detectedAt: Date.now(), hlc: vault.hlc.tick(), value: 'Notă' }],
      },
    ]);
  const user = open();
  await user.click(back());
  expect(await screen.findByText('Dosar')).toBeVisible();
  if (kind === 'empty') {
    expect(session()).toBeUndefined();
    // Legacy protocols have no allocation grant.
    expect(api.post).not.toHaveBeenCalled();
  } else {
    expect(session()).toBeDefined();
    expect(api.post).not.toHaveBeenCalled();
  }
});
it('archives the synchronized protocol visible at the first edit', () => {
  useEntities.getState().put('session', id, { status: 'finalizata', q1: 'Inițial' });
  open();
  act(() => {
    useEntities.getState().put('session', id, { q1: 'Actualizat pe telefon' });
  });
  edit(p.questions.q1, 'Modificat local');
  edit(p.questions.q2, 'Alt câmp');
  expect(session()?.data.revisions.map((revision) => revision.q1)).toEqual([
    'Actualizat pe telefon',
  ]);
});
it('records the opening snapshot once, shows read-only changes and isolates Escape', async () => {
  useEntities.getState().put('session', id, { status: 'finalizata', q1: 'vechi' });
  const user = open();
  await tool(user, p.focusEnter);
  edit('Data', '2026-04-04');
  edit(p.numberLabel, 'A-042');
  edit(p.questions.q1, 'nou');
  edit(p.questions.q2, 'text');
  expect(session()?.data.revisions).toEqual([
    expect.objectContaining({
      date: '2026-03-01',
      protocolLabel: '0001',
      q1: 'vechi',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      deviceId: vault.deviceId,
    }),
  ]);
  expect(screen.getByText(p.editedAfterFinalizeAt(fmtDate(Date.now())))).toBeVisible();
  await tool(user, 'Versiuni anterioare (1)');
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('vechi', { selector: 'del' })).toBeVisible();
  expect(within(dialog).getByText('nou', { selector: 'ins' })).toBeVisible();
  expect(within(dialog).queryByRole('button', { name: /șterge/i })).toBeNull();
  expect(document.querySelector('[style]')).toBeNull();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('.tf-shell-focus')).toBeTruthy();
  await user.keyboard('{Escape}');
  expect(document.querySelector('.tf-shell-focus')).toBeNull();
});
it('prevents provisional exports', async () => {
  useEntities.getState().put('session', id, { protocolProvisional: true });
  const menu = await openMenu(open());
  expect(menu.getByRole('button', { name: t.pdf.printAction })).toBeDisabled();
  expect(menu.getByRole('button', { name: t.pdf.exportAction })).toBeDisabled();
  expect(menu.getByRole('button', { name: t.pdf.editableAction })).toBeDisabled();
  expect(screen.getByText(p.provisionalExportBlocked)).toBeVisible();
});
it('reuses an empty protocol after autosave and an acknowledged deletion', async () => {
  const server = new FakeServer();
  server.counters.set('protocol-test:protocol', 1);
  vi.mocked(api.post).mockImplementation(server.post.bind(server));
  id = await createSessionRecord(clientId);
  expect(session()?.data.protocolNo).toBe(2);
  const engine = new SyncEngine({
    api: server,
    localDb,
    vault,
    entities: useEntities,
    hlc: vault.hlc,
  });
  engine.start();
  try {
    const user = open();
    await vi.waitFor(() => expect(saveQueue.has(id)).toBe(false));
    await user.click(back());
    expect(await screen.findByText('Dosar')).toBeVisible();
    expect(server.records.get(id)?.deleted).toBe(true);
    const next = await createSessionRecord(clientId);
    expect(selectSession(useEntities.getState(), next)?.data.protocolNo).toBe(2);
  } finally {
    engine.stop();
  }
});

it('does not release an unsaved deletion', async () => {
  vi.spyOn(saveQueue, 'flush').mockResolvedValue();
  const user = open();
  await user.click(back());
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByText(p.discardedToast)).toBeNull();
});
it('diffs words and bounds work on very long input', () => {
  expect(diffText('da', 'da')).toEqual([{ kind: 'same', text: 'da' }]);
  expect(diffText('da nu', 'da și')).toEqual([
    { kind: 'same', text: 'da ' },
    { kind: 'removed', text: 'nu' },
    { kind: 'added', text: 'și' },
  ]);
  const before = 'da\n'.repeat(6000),
    after = 'nu\n'.repeat(6000);
  expect(diffText(before, after)).toEqual([
    { kind: 'removed', text: before },
    { kind: 'added', text: after },
  ]);
});
it('stays on the protocol while local changes remain pending', async () => {
  vi.spyOn(saveQueue, 'flush').mockResolvedValue();
  const user = open();
  edit(p.questions.q1, 'nesalvat');
  await user.click(back());
  expect(await screen.findByText(/Salvarea este în așteptare/)).toBeVisible();
  expect(screen.queryByText('Dosar')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.getByLabelText(p.questions.q1)).toHaveValue('nesalvat');
});
it('takes a fresh snapshot after reopening and ignores name-only edits', async () => {
  useEntities.getState().put('session', id, { status: 'finalizata', q1: 'inițial' });
  const user = open();
  edit(p.meta.therapist, 'Dr. AM');
  expect(session()?.data.revisions).toHaveLength(0);
  edit(p.questions.q1, 'prima editare');
  await user.click(back());
  await screen.findByText('Dosar');
  open();
  edit(p.questions.q2, 'a doua editare');
  expect(session()?.data.revisions.map((r) => r.q1)).toEqual(['inițial', 'prima editare']);
});
it('prevents provisional dossier exports including keyboard printing', async () => {
  useEntities.getState().put('client', clientId, { numberProvisional: true });
  const menu = await openMenu(open());
  expect(menu.getByRole('button', { name: t.pdf.printAction })).toBeDisabled();
  expect(menu.getByRole('button', { name: t.pdf.exportAction })).toBeDisabled();
  expect(menu.getByRole('button', { name: t.pdf.editableAction })).toBeDisabled();
  expect(screen.getByText(p.provisionalClientBlocked)).toBeVisible();
  expect(document.querySelector('.tf-accpi-sheet')).toHaveAttribute('data-print-blocked', 'true');
  expect(fireEvent.keyDown(window, { key: 'p', ctrlKey: true })).toBe(false);
});

it.each([true, false])('guards PDF delivery after async work, lock=%s', async (lock) => {
  const blob = new Blob(['mock PDF']);
  let complete!: (file: Blob) => void;
  vi.mocked(buildProtocolPdf)
    .mockClear()
    .mockReturnValueOnce(
      new Promise<Blob>((resolve) => {
        complete = resolve;
      }),
    );
  vi.mocked(shareOrDownloadPdf).mockClear();
  const user = open();
  await tool(user, t.pdf.exportAction);
  await vi.waitFor(() => expect(buildProtocolPdf).toHaveBeenCalledOnce());
  if (lock) await act(async () => vault.lock());
  await act(async () => {
    complete(blob);
  });
  if (lock) expect(shareOrDownloadPdf).not.toHaveBeenCalled();
  else
    expect(shareOrDownloadPdf).toHaveBeenCalledWith(
      blob,
      'Protocol-0001-AM-sed1.pdf',
      'Protocol 0001',
      expect.any(Function),
    );
});

it('updates payment status, method and amount without inline styles', async () => {
  useEntities.getState().put('session', id, { status: 'finalizata' });
  const user = open();
  const paymentBar = document.querySelector('.tf-protocol-payment');
  expect(paymentBar).not.toBeNull();
  expect(paymentBar).toHaveAttribute('data-payment-status', 'neplatita');

  const statusGroup = screen.getByRole('group', { name: t.financial.fields.status });
  await user.click(within(statusGroup).getByRole('button', { name: t.financial.status.platita }));
  expect(session()?.data.paymentStatus).toBe('platita');
  expect(session()?.data.paymentMethod).toBe('cash');

  const methodSelect = screen.getByLabelText(t.financial.fields.method);
  await user.selectOptions(methodSelect, 'card');
  expect(session()?.data.paymentMethod).toBe('card');

  const amountInput = screen.getByLabelText(t.financial.fields.amount);
  fireEvent.change(amountInput, { target: { value: '320' } });
  expect(session()?.data.paymentAmount).toBe(320);

  // Clamps above 100000 and negative values
  fireEvent.change(amountInput, { target: { value: '150000' } });
  expect(session()?.data.paymentAmount).toBe(100000);
  fireEvent.change(amountInput, { target: { value: '-50' } });
  expect(session()?.data.paymentAmount).toBe(0);

  await user.click(within(statusGroup).getByRole('button', { name: t.financial.status.pro_bono }));
  expect(session()?.data.paymentStatus).toBe('pro_bono');
  expect(session()?.data.paymentMethod).toBeNull();
  expect(screen.getByLabelText(t.financial.fields.amount)).toBeDisabled();
  expect(screen.getByLabelText(t.financial.fields.amount)).toHaveValue(0);

  expect(document.querySelector('[style]')).toBeNull();
});

it('does not create clinical revisions or editedAfterFinalizeAt when editing payment on a finalized protocol', async () => {
  useEntities.getState().put('session', id, {
    status: 'finalizata',
    q1: 'Notă clinică',
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 250,
  });
  const user = open();

  const statusGroup = screen.getByRole('group', { name: t.financial.fields.status });
  await user.click(within(statusGroup).getByRole('button', { name: t.financial.status.platita }));
  await user.selectOptions(screen.getByLabelText(t.financial.fields.method), 'transfer');
  fireEvent.change(screen.getByLabelText(t.financial.fields.amount), { target: { value: '300' } });

  expect(session()?.data.paymentStatus).toBe('platita');
  expect(session()?.data.paymentMethod).toBe('transfer');
  expect(session()?.data.paymentAmount).toBe(300);
  expect(session()?.data.revisions).toHaveLength(0);
  expect(session()?.data.editedAfterFinalizeAt).toBeNull();
});

it('asks for payment after the session, never beside the running answers or in full screen', async () => {
  const user = open();
  expect(document.querySelector('.tf-protocol-payment')).toBeNull();
  act(() => {
    useEntities.getState().put('session', id, { status: 'finalizata' });
  });
  expect(document.querySelector('.tf-protocol-payment')).not.toBeNull();
  await tool(user, p.focusEnter);
  expect(document.querySelector('.tf-protocol-payment')).toBeNull();
  await user.click(screen.getByRole('button', { name: p.focusExit }));
  expect(document.querySelector('.tf-protocol-payment')).not.toBeNull();
});
it.each([
  { noteDraft: 'Doar notițe rapide' },
  { paymentStatus: 'platita' as const, paymentMethod: 'card' as const },
  { paymentAmount: 99 },
  { appointmentId: uuid7() },
  { supervision: true },
  { timer: { since: null, elapsed: 1000 } },
])('keeps a session with useful data even without ACCPI answers, case %#', async (patch) => {
  useEntities.getState().put('session', id, patch);
  const user = open();
  await user.click(back());
  expect(await screen.findByText('Dosar')).toBeVisible();
  const row = await localDb.records.get(id);
  if (!row?.env) throw Error('Missing encrypted protocol');
  expect(await vault.decrypt(id, row.env)).toMatchObject({ data: patch });
});

it('dictates only on request in local Romanian and aborts when hidden', async () => {
  const abort = vi.fn();
  const available = vi.fn().mockResolvedValue('available');
  class LocalSpeech {
    static available = available;
    get processLocally() {
      return this.local;
    }
    set processLocally(next: boolean) {
      this.local = next;
    }
    local = false;
    lang = '';
    onresult?: (event: unknown) => void;
    abort = abort;
    start() {
      expect(this.local).toBe(true);
      expect(this.lang).toBe('ro-RO');
      this.onresult?.({
        resultIndex: 0,
        results: [{ 0: { transcript: 'Notă sintetică' }, isFinal: true }],
      });
    }
  }
  vi.stubGlobal('SpeechRecognition', LocalSpeech);
  try {
    const user = open();
    await user.click(screen.getByRole('button', { name: 'Notițe' }));
    expect(available).not.toHaveBeenCalled();
    await user.click(screen.getByText('Dictează local în română'));
    expect(available).toHaveBeenCalledWith(
      expect.objectContaining({ langs: ['ro-RO'], processLocally: true }),
    );
    expect(session()?.data.noteDraft).toBe('Notă sintetică');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(abort).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
