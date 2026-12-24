import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7, type ClientData, type SessionData } from '@terafolio/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { wipeLocal } from '../../local/db';
import { selectClient, selectSession, useEntities } from '../../local/entities';
import { openMore } from '../../test-dossier';
import { vault } from '../../local/vault';
import { buildSupervisionPdf } from '../../pdf/supervision-pdf';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { DossierScreen } from '../dossier/DossierScreen';
import { LibraryScreen } from '../library/LibraryScreen';
import { ProtocolScreen } from '../protocol/ProtocolScreen';

vi.mock('../../pdf/supervision-pdf', () => ({
  buildSupervisionPdf: vi.fn(async () => new Blob(['%PDF-'])),
}));
vi.mock('../../lib/share-or-download', () => ({ shareOrDownloadPdf: vi.fn() }));

const s = t.supervision;
const clientId = uuid7();
const otherId = uuid7();

function client(patch: Partial<ClientData>): ClientData {
  return {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'SV',
    startDate: '2026-03-01',
    ...patch,
  };
}

function addSession(no: number, patch: Partial<SessionData> = {}): string {
  const id = uuid7();
  useEntities.getState().create('session', id, {
    clientId,
    protocolNo: no,
    protocolProvisional: false,
    sessionNo: no,
    date: `2026-03-${String(no).padStart(2, '0')}`,
    durationMin: 50,
    therapistName: 'Ioana',
    clientLabel: '#001 · SV',
    q1: 'Răspuns ' + no,
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 0,
    appointmentId: null,
    ...patch,
  });
  return id;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca" element={<LibraryScreen />}>
          <Route path=":clientId" element={<DossierScreen />} />
        </Route>
        <Route path="/protocoale/:sessionId" element={<ProtocolScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => ({
      matches: false,
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
  await vault.unlock({ userId: 'sup-test', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useEntities.getState().create('client', clientId, client({}));
  useEntities.getState().create('client', otherId, client({ number: 2, code: 'OT' }));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.mocked(buildSupervisionPdf).mockClear();
  vi.mocked(shareOrDownloadPdf).mockClear();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});

describe('Pregătire supervizare', () => {
  it('marks a dossier for supervision and filters the library down to it', async () => {
    renderAt('/biblioteca/' + clientId);
    openMore(s.markDossier);
    expect(selectClient(useEntities.getState(), clientId)?.data.supervision).toBe(true);
    expect(screen.getByRole('button', { name: s.unmarkDossier })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText(s.dossierBadge, { selector: '.tf-dossier-header *' })).toBeVisible();

    const user2 = renderAt('/biblioteca');
    const library = screen.getAllByRole('region', { name: t.library.title }).at(-1);
    if (!library) throw Error('library not rendered');
    const lib = within(library);
    expect(lib.getByText('OT')).toBeVisible();
    await user2.click(lib.getByRole('button', { name: s.filterLabel }));
    expect(lib.queryByText('OT')).toBeNull();
    expect(lib.getByText('SV')).toBeVisible();
  });

  it('flags a finalized session from the protocol without recording a clinical revision', async () => {
    const id = addSession(1);
    const user = renderAt('/protocoale/' + id);
    await user.click(screen.getByRole('button', { name: t.protocol.menu }));
    await user.click(screen.getByRole('button', { name: s.markSession }));
    const live = selectSession(useEntities.getState(), id)?.data;
    expect(live?.supervision).toBe(true);
    expect(live?.revisions).toHaveLength(0);
    expect(live?.editedAfterFinalizeAt).toBeNull();
    expect(screen.getByText(s.sessionBadge)).toBeVisible();
    await user.click(screen.getByRole('button', { name: t.protocol.menu }));
    await user.click(screen.getByRole('button', { name: t.protocol.focusEnter }));
    expect(screen.queryByText(s.sessionBadge)).toBeNull();
  });

  it('exports the case summary with marked protocols first and blocks provisional dossiers', async () => {
    for (let no = 1; no <= 6; no++) addSession(no, { supervision: no === 1 });
    const user = renderAt('/biblioteca/' + clientId);
    openMore(s.pdfAction);
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('radio', { name: '3' }));
    expect(dialog.getByText(s.preview(3, 0))).toBeVisible();
    expect(dialog.getByRole('button', { name: s.pdfGenerate })).toBeDisabled();
    await user.click(dialog.getByRole('checkbox', { name: s.anonymityConfirm }));
    await user.click(dialog.getByRole('button', { name: s.pdfGenerate }));
    await waitFor(() => expect(shareOrDownloadPdf).toHaveBeenCalledTimes(1));
    const input = vi.mocked(buildSupervisionPdf).mock.calls[0]?.[0];
    expect(input?.sessions.map((x) => x.sessionNo)).toEqual([1, 5, 6]);
    expect(vi.mocked(shareOrDownloadPdf).mock.calls[0]?.[1]).toBe('Rezumat-supervizare-001-SV.pdf');
    expect(await screen.findByText(s.pdfSuccess)).toBeVisible();

    useEntities.getState().put('client', clientId, { numberProvisional: true });
    openMore(s.pdfAction);
    const blocked = within(screen.getByRole('dialog'));
    expect(blocked.getByText(s.provisionalBlocked)).toBeVisible();
    expect(blocked.getByRole('button', { name: s.pdfGenerate })).toBeDisabled();
  });
});
