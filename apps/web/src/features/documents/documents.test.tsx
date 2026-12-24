import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, MAX_DOCUMENT_BYTES, MAX_LOGO_BYTES, uuid7 } from '@terafolio/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../../test/fake-server';
import { downloadBlob } from '../../lib/download';
import { localDb, wipeLocal } from '../../local/db';
import { selectDocumentsForClient, selectProfile, useEntities } from '../../local/entities';
import { openMore } from '../../test-dossier';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { DossierScreen } from '../dossier/DossierScreen';
import { ProfileScreen } from '../settings/ProfileScreen';

vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));

const d = t.documents;
const clientId = uuid7();
const PDF = new TextEncoder().encode('%PDF-1.7\nconfidential consent\n%%EOF');
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
let server: FakeServer;
const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;

function renderDocuments() {
  render(
    <MemoryRouter initialEntries={['/biblioteca/' + clientId]}>
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  return { user, open: async () => openMore(/^Documente/) };
}

function choose(label: string, file: File) {
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
}

const ascii = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

beforeEach(async () => {
  server = new FakeServer();
  vi.stubGlobal('fetch', server.fetch.bind(server));
  URL.createObjectURL = vi.fn(() => 'blob:test/' + uuid7());
  URL.revokeObjectURL = vi.fn();
  await vault.unlock({ userId: 'docs-test', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useEntities.getState().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'DO',
    startDate: '2026-03-01',
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(downloadBlob).mockClear();
  URL.createObjectURL = realCreate;
  URL.revokeObjectURL = realRevoke;
  clearToasts();
  await vault.lock();
  await wipeLocal();
});

describe('Documente criptate în dosar', () => {
  it('uploads a PDF encrypted end-to-end, lists it and keeps only ciphertext on server and disk', async () => {
    const { open } = renderDocuments();
    await open();
    expect(screen.getByText(d.emptyTitle)).toBeVisible();
    choose(d.uploadAction, new File([PDF], 'Consimțământ.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('Consimțământ.pdf')).toBeVisible();
    expect(await screen.findByText(d.toasts.uploaded)).toBeVisible();
    openMore('Documente (1)');

    const [doc] = selectDocumentsForClient(useEntities.getState(), clientId);
    expect(doc?.data).toMatchObject({ name: 'Consimțământ.pdf', mime: 'application/pdf' });
    const stored = [...server.blobs.values()];
    expect(stored).toHaveLength(1);
    expect(ascii(stored[0]?.ciphertext ?? new Uint8Array())).not.toContain('confidential');
    const cached = await localDb.blobs.toArray();
    expect(cached).toHaveLength(1);
    expect(ascii(cached[0]?.ciphertext ?? new Uint8Array())).not.toContain('confidential');
    expect(await screen.findByText(/MB din 250 MB utilizați/)).toBeVisible();
  });

  it('rejects SVG/HTML disguised files and files over 10 MB before anything is uploaded', async () => {
    const { open } = renderDocuments();
    await open();
    choose(
      d.uploadAction,
      new File(['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'], 'x.pdf', {
        type: 'application/pdf',
      }),
    );
    expect(await screen.findByText(d.unsupportedType)).toBeVisible();
    choose(
      d.uploadAction,
      new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], 'mare.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText(d.fileTooLarge)).toBeVisible();
    expect(server.blobs.size).toBe(0);
    expect(selectDocumentsForClient(useEntities.getState(), clientId)).toHaveLength(0);
  });

  it('downloads on demand, pins for offline use and deletes after a custom confirmation', async () => {
    const { user, open } = renderDocuments();
    await open();
    choose(d.uploadAction, new File([PDF], 'fisa.pdf', { type: 'application/pdf' }));
    await screen.findByText('fisa.pdf');
    await localDb.blobs.clear();

    await user.click(screen.getByRole('button', { name: d.downloadLabel('fisa.pdf') }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const call = vi.mocked(downloadBlob).mock.calls[0];
    if (!call) throw Error('downloadBlob was not called');
    const [blob, name] = call;
    expect(name).toBe('fisa.pdf');
    expect(ascii(new Uint8Array(await blob.arrayBuffer()))).toContain('confidential');

    const pin = screen.getByRole('button', { name: d.pinOffline + ': fisa.pdf' });
    expect(pin).toHaveAttribute('aria-pressed', 'false');
    await user.click(pin);
    await waitFor(() => expect(pin).toHaveAttribute('aria-pressed', 'true'));
    expect((await localDb.blobs.toArray())[0]?.pinned).toBe(1);
    expect(screen.getByText(/Disponibil offline/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: d.deleteLabel('fisa.pdf') }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(d.deleteConfirmDescription('fisa.pdf'))).toBeVisible();
    await user.click(dialog.getByRole('button', { name: t.common.delete }));
    expect(await screen.findByText(d.emptyTitle)).toBeVisible();
    await waitFor(() => expect(server.blobs.size).toBe(0));
    expect(await localDb.blobs.count()).toBe(0);
  });

  it('tells the user a document is not available offline when it was never cached', async () => {
    const { user, open } = renderDocuments();
    await open();
    choose(d.uploadAction, new File([PDF], 'scan.pdf', { type: 'application/pdf' }));
    await screen.findByText('scan.pdf');
    await localDb.blobs.clear();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: d.openLabel('scan.pdf') }));
    expect(await screen.findByText(d.offlineUnavailable)).toBeVisible();
  });

  it('opens a document with the MIME sniffed from its decrypted bytes, never the synced label', async () => {
    const { user, open } = renderDocuments();
    await open();
    choose(d.uploadAction, new File([PDF], 'act.pdf', { type: 'application/pdf' }));
    await screen.findByText('act.pdf');
    const [doc] = selectDocumentsForClient(useEntities.getState(), clientId);
    if (!doc) throw Error('document missing');
    useEntities.getState().put('document', doc.id, { mime: 'text/html' as never });
    const opened = vi.fn();
    vi.stubGlobal('open', opened);

    await user.click(screen.getByRole('button', { name: d.openLabel('act.pdf') }));
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    const blob = vi.mocked(URL.createObjectURL).mock.calls.at(-1)?.[0];
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).type).toBe('application/pdf');
  });
});

describe('Logo cabinet', () => {
  it('uploads an encrypted pinned logo, previews it, rejects bad files and removes it', async () => {
    render(
      <MemoryRouter>
        <ToastRegion />
        <ProfileScreen />
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    choose(t.profile.logoUpload, new File(['<svg/>'], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByText(t.profile.logoTypeError)).toBeVisible();
    choose(
      t.profile.logoUpload,
      new File([new Uint8Array(MAX_LOGO_BYTES + 1)], 'logo.png', { type: 'image/png' }),
    );
    expect(await screen.findByText(t.profile.logoMaxSizeError)).toBeVisible();

    choose(t.profile.logoUpload, new File([PNG], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByRole('img', { name: t.profile.logoPreviewAlt })).toBeVisible();
    const profile = selectProfile(useEntities.getState());
    expect(profile.logoMime).toBe('image/png');
    expect((await localDb.blobs.get(profile.logoBlobId ?? ''))?.pinned).toBe(1);
    expect(server.blobs.size).toBe(1);

    // The preview can appear while the encrypted profile is still being flushed.
    const removeLogo = screen.getByRole('button', { name: t.profile.logoRemove });
    await waitFor(() => expect(removeLogo).toBeEnabled());
    await user.click(removeLogo);
    expect(await screen.findByText(t.profile.logoRemovedToast)).toBeVisible();
    expect(screen.queryByRole('img', { name: t.profile.logoPreviewAlt })).toBeNull();
    expect(selectProfile(useEntities.getState()).logoBlobId ?? null).toBeNull();
    await waitFor(() => expect(server.blobs.size).toBe(0));
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
});
