import 'fake-indexeddb/auto';
import {
  CLIENT_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type ClientData,
  type ProfileData,
} from '@terafolio/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../../test/fake-server';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import { localDb, wipeLocal } from '../../local/db';
import {
  loadAll,
  selectClient,
  selectDocumentsForClient,
  selectProfile,
  useEntities,
} from '../../local/entities';
import { createSessionRecord, todayIsoDate } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { buildAgreementPdf } from '../../pdf/agreement-pdf';
import { openMore } from '../../test-dossier';
import { fmtDate, t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { DossierScreen } from '../dossier/DossierScreen';
import { ProfileScreen } from '../settings/ProfileScreen';
import { AgreementSettings } from './AgreementSettings';
import { AGREEMENT_VERSION, ORIGINAL } from './text';

vi.mock('../../pdf/agreement-pdf', () => ({
  buildAgreementPdf: vi.fn(async () => new Blob(['%PDF-'])),
}));
vi.mock('../../lib/share-or-download', () => ({ shareOrDownloadPdf: vi.fn() }));

const id = uuid7();
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1]);
const today = todayIsoDate();
const original = (section: string) => ORIGINAL.find((s) => s.id === section)?.body ?? '';
const data = () => selectClient(useEntities.getState(), id)?.data;
const profile = () => selectProfile(useEntities.getState());
const change = (patch: Partial<ClientData>) => useEntities.getState().put('client', id, patch);
const settle = (patch: Partial<ProfileData>) =>
  useEntities.getState().put('profile', PROFILE_ID, patch);

function open(path = '/biblioteca/' + id) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
        <Route path="/setari/profil" element={<ProfileScreen />} />
        <Route path="/setari/acord" element={<AgreementSettings />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
async function reload() {
  await act(async () => {
    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
  });
}

beforeEach(async () => {
  await vault.unlock({ userId: 'agreement', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useEntities.getState().create('client', id, {
    ...CLIENT_DEFAULTS,
    number: 7,
    numberProvisional: false,
    code: 'AM',
    displayName: 'Ana Matei',
    startDate: '2026-03-01',
    fee: 200,
    reason: 'Anxietate',
    notes: 'Notă clinică',
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.mocked(buildAgreementPdf).mockClear();
  vi.mocked(shareOrDownloadPdf).mockClear();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});

describe('Acordul din dosar', () => {
  it('goes from a new dossier to a signed agreement, in the dossier’s summary', async () => {
    settle({ therapistName: 'Ioana Pop' });
    const user = open();
    await user.click(screen.getByRole('button', { name: 'Pregătește acordul' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Acord și GDPR' }));
    expect(sheet.getByRole('radio', { name: 'Clientul' })).toBeChecked();
    expect(sheet.getByText(/o dată pe săptămână, 50 de minute, 200 RON/)).toBeVisible();
    const name = sheet.getByLabelText('Numele de pe document');
    expect(name).toHaveValue('Ana Matei');
    await user.clear(name);
    await user.type(name, 'Ana-Maria Matei');
    await user.click(sheet.getByRole('button', { name: 'Descarcă acordul PDF' }));

    await waitFor(() => expect(shareOrDownloadPdf).toHaveBeenCalledTimes(1));
    // The exact input: nothing clinical can reach the document.
    expect(vi.mocked(buildAgreementPdf).mock.calls[0]?.[0]).toEqual({
      profile: expect.objectContaining({ therapistName: 'Ioana Pop' }),
      signer: 'client',
      name: 'Ana-Maria Matei',
      client: { fee: 200, frequency: 'saptamanal' },
      logo: null,
    });
    expect(vi.mocked(shareOrDownloadPdf).mock.calls[0]?.[1]).toBe('Acord-terapeutic-AM.pdf');
    expect(data()).toMatchObject({
      displayName: 'Ana Matei',
      agreement: { signer: 'client', signedOn: null },
    });

    await user.click(sheet.getByRole('button', { name: t.common.close }));
    expect(screen.getByText('De semnat')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Semnat azi' }));
    expect(data()?.agreement).toEqual({ signer: 'client', signedOn: today });
    expect(screen.queryByText('Acord terapeutic')).toBeNull();
    expect(screen.getByText('Acord semnat pe ' + fmtDate(today))).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Anulează' }));
    expect(screen.getByText('De semnat')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Semnat azi' }));

    await reload();
    expect(data()?.agreement).toEqual({ signer: 'client', signedOn: today });
    expect(JSON.stringify(await localDb.records.toArray())).not.toContain('signedOn');
  });

  it('proposes the parents for a client under 18 and keeps the choice', async () => {
    change({ age: 15 });
    const user = open();
    openMore('Acord și GDPR');
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByRole('radio', { name: 'Părinții' })).toBeChecked();
    await user.click(sheet.getByRole('radio', { name: 'Familia' }));
    await user.click(sheet.getByRole('button', { name: 'Descarcă acordul PDF' }));
    await waitFor(() => expect(data()?.agreement?.signer).toBe('family'));
    await user.click(sheet.getByRole('button', { name: t.common.close }));
    openMore(/Acord și GDPR/);
    expect(screen.getByRole('radio', { name: 'Familia' })).toBeChecked();
  });

  it('shows what is missing until the practice is filled in and the text is read', () => {
    open();
    openMore('Acord și GDPR');
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/Citește textul înainte să îl folosești/)).toBeVisible();
    expect(
      sheet.getByText(
        'Lipsesc de pe document: numele tău, adresa, telefonul și forma de psihoterapie.',
      ),
    ).toBeVisible();
    for (const link of sheet.getAllByRole('link'))
      expect(link).toHaveAttribute('href', '/setari/acord');
    act(() =>
      settle({
        therapistName: 'Ioana Pop',
        practiceAddress: 'Str. Lalelelor 3',
        practicePhone: '0712 345 678',
        therapyForm: 'integrativă',
        agreementReviewed: AGREEMENT_VERSION,
      }),
    );
    expect(sheet.queryByText(/Citește textul/)).toBeNull();
    expect(sheet.queryByText(/Lipsesc de pe document/)).toBeNull();
  });

  it('says when the name and the fee are left for the pen', async () => {
    change({ displayName: '', fee: 0, frequency: 'la_cerere' });
    const user = open();
    openMore('Acord și GDPR');
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/la cerere, 50 de minute; tariful se scrie de mână/)).toBeVisible();
    await user.click(sheet.getByRole('button', { name: 'Descarcă acordul PDF' }));
    await waitFor(() =>
      expect(vi.mocked(buildAgreementPdf).mock.calls[0]?.[0]).toMatchObject({ name: '' }),
    );
  });

  it('takes the date of an agreement signed earlier, on paper, and lets it go', async () => {
    open();
    openMore('Acord și GDPR');
    const sheet = within(screen.getByRole('dialog'));
    const date = sheet.getByLabelText('Semnat la');
    fireEvent.change(date, { target: { value: '2025-10-03' } });
    expect(data()?.agreement).toEqual({ signer: 'client', signedOn: '2025-10-03' });
    fireEvent.change(date, { target: { value: '' } });
    expect(data()?.agreement).toEqual({ signer: 'client', signedOn: null });
    fireEvent.change(date, { target: { value: '2025-10-03' } });
    fireEvent.click(sheet.getByRole('button', { name: t.common.close }));
    openMore('Acord și GDPR semnat');
    expect(screen.getByLabelText('Semnat la')).toHaveValue('2025-10-03');
  });

  it('files the signed copy among the documents, encrypted, one photo for each page', async () => {
    const server = new FakeServer();
    vi.stubGlobal('fetch', server.fetch.bind(server));
    change({ agreement: { signer: 'client', signedOn: today } });
    open();
    openMore(/Acord și GDPR/);
    const sheet = within(screen.getByRole('dialog'));
    const add = (...files: File[]) =>
      fireEvent.change(sheet.getByLabelText('Adaugă copia semnată'), { target: { files } });
    const names = () =>
      selectDocumentsForClient(useEntities.getState(), id).map((doc) => doc.data.name);
    const title = 'Acord semnat ' + fmtDate(today);
    add(
      new File([new TextEncoder().encode('%PDF-1.7\nsemnat\n%%EOF')], 'scan.pdf', {
        type: 'application/pdf',
      }),
    );
    // Said in the sheet: messages at the bottom of the page wait behind it.
    expect(await sheet.findByText('Copia semnată este în Documente.')).toBeVisible();
    expect(names()).toEqual([title + '.pdf']);
    const photo = new File([PNG], 'IMG_0001.png', { type: 'image/png' });
    add(photo, photo);
    await waitFor(() => expect(names()).toHaveLength(3));
    expect(new Set(names())).toEqual(
      new Set([title + '.pdf', title + ' (2).png', title + ' (3).png']),
    );
    expect(server.blobs.size).toBe(3);
  });

  it('refuses a file of another kind and says why', async () => {
    change({ agreement: { signer: 'client', signedOn: today } });
    open();
    openMore(/Acord și GDPR/);
    fireEvent.change(screen.getByLabelText('Adaugă copia semnată'), {
      target: { files: [new File(['<html></html>'], 'pagina.html', { type: 'text/html' })] },
    });
    expect(await screen.findByText(t.documents.unsupportedType)).toBeVisible();
    expect(selectDocumentsForClient(useEntities.getState(), id)).toHaveLength(0);
  });

  it('keeps a signature written while the document was being made', async () => {
    let finish: (made: Blob) => void = () => {};
    vi.mocked(buildAgreementPdf).mockReturnValueOnce(new Promise((done) => (finish = done)));
    const user = open();
    openMore('Acord și GDPR');
    await user.click(screen.getByRole('button', { name: 'Descarcă acordul PDF' }));
    await waitFor(() => expect(buildAgreementPdf).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Semnat azi' }));
    finish(new Blob(['%PDF-']));
    await waitFor(() => expect(shareOrDownloadPdf).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: 'Descarcă acordul PDF' })).toBeEnabled();
    expect(data()?.agreement).toEqual({ signer: 'client', signedOn: today });
  });

  it('stops waiting for a signature that will not come', async () => {
    change({ agreement: { signer: 'couple', signedOn: null } });
    const user = open();
    openMore('Acord și GDPR de semnat');
    await user.click(screen.getByRole('button', { name: 'Nu mai aminti' }));
    expect(screen.queryByRole('button', { name: 'Nu mai aminti' })).toBeNull();
    await reload();
    expect(data()?.agreement).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Rezumat' }));
    expect(screen.getByRole('heading', { name: 'Următoarea ședință' })).toBeVisible();
    expect(screen.queryByText('Acord terapeutic')).toBeNull();
  });

  it('leaves the summary of an ongoing dossier alone', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const sessionId = await createSessionRecord(id, { date: '2026-03-02' });
    useEntities.getState().put('session', sessionId, { status: 'finalizata', finalizedAt: 1 });
    open();
    expect(screen.queryByText('Acord terapeutic')).toBeNull();
    // Once prepared, it waits for the signature like any other.
    act(() => change({ agreement: { signer: 'client', signedOn: null } }));
    expect(screen.getByText('De semnat')).toBeVisible();
  });
});

describe('Textul acordului din Setări', () => {
  it('is reached from Cabinet', async () => {
    const user = open('/setari/profil');
    await user.click(screen.getByRole('link', { name: 'Acord terapeutic și GDPR' }));
    expect(screen.getByLabelText('Adresa cabinetului')).toBeVisible();
  });

  it('keeps the practice’s details and wording encrypted, and only what was changed', async () => {
    const user = open('/setari/acord');
    fireEvent.change(screen.getByLabelText('Adresa cabinetului'), {
      target: { value: 'Str. Lalelelor 3' },
    });
    await user.click(screen.getByRole('checkbox', { name: 'Lucrez în supervizare' }));
    await user.click(screen.getByText('Textul acordului'));
    const fees = screen.getByLabelText('Plata');
    expect(fees).toHaveValue(original('fees'));
    fireEvent.change(fees, { target: { value: 'Plata se face lunar.' } });
    fireEvent.change(screen.getByLabelText('Ședințele online'), { target: { value: '' } });
    expect(screen.getByText('Nu apare pe document.')).toBeVisible();

    await reload();
    expect(profile()).toMatchObject({
      practiceAddress: 'Str. Lalelelor 3',
      inSupervision: true,
      agreementText: { fees: 'Plata se face lunar.', online: '' },
    });
    expect(JSON.stringify(await localDb.records.toArray())).not.toMatch(/Lalelelor|lunar/);

    const back = screen.getAllByRole('button', { name: /Revino la textul inițial/ });
    expect(back).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Revino la textul inițial: Plata' }));
    expect(screen.getByLabelText('Plata')).toHaveValue(original('fees'));
    expect(screen.getByLabelText('Plata')).toHaveFocus();
    expect(profile().agreementText).toEqual({ online: '' });
  });

  it('asks for a reading again when the original text has changed', async () => {
    settle({ agreementReviewed: '2020-01-01' });
    const user = open('/setari/acord');
    const read = screen.getByRole('checkbox', { name: 'Am citit textul și îl folosesc' });
    expect(read).not.toBeChecked();
    await user.click(read);
    expect(profile().agreementReviewed).toBe(AGREEMENT_VERSION);
    await user.click(read);
    expect(profile().agreementReviewed).toBe('');
  });

  it('gives a blank copy, to read or to show to a lawyer', async () => {
    const user = open('/setari/acord');
    await user.click(screen.getByRole('button', { name: 'Descarcă un exemplar necompletat' }));
    await waitFor(() => expect(shareOrDownloadPdf).toHaveBeenCalledTimes(1));
    const input = vi.mocked(buildAgreementPdf).mock.calls[0]?.[0];
    expect(input).toMatchObject({ signer: 'client', name: '' });
    expect(input).not.toHaveProperty('client');
    expect(vi.mocked(shareOrDownloadPdf).mock.calls[0]?.[1]).toBe('Acord-terapeutic.pdf');
  });
});
