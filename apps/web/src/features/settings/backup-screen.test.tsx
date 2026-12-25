import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, PROFILE_ID, uuid7, type BackupPayload } from '@terafolio/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../../lib/download';
import * as backup from '../../local/backup';
import { localDb, wipeLocal } from '../../local/db';
import { useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { BackupBanner } from './BackupBanner';
import { BackupScreen } from './BackupScreen';

vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));
vi.mock('../../local/numbering', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../local/numbering')>()),
  todayIsoDate: () => '2026-12-14',
}));
vi.mock('../../local/backup', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../local/backup')>();
  return {
    ...real,
    exportBackup: vi.fn(),
    readBackup: vi.fn(),
    importBackup: vi.fn(),
    getLastBackupAt: vi.fn(),
    markBackupSaved: vi.fn(),
  };
});

const b = t.backup;
const PASSWORD = 'parola-backup-lunga';
const payload: BackupPayload = { exportedAt: '2026-12-01T10:00:00.000Z', records: [], blobs: [] };

function renderScreen() {
  render(
    <MemoryRouter>
      <ToastRegion />
      <BackupScreen />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

function chooseFile() {
  fireEvent.change(screen.getByLabelText(b.chooseFile), {
    target: { files: [new File(['{}'], 'Backup-terafolio-2026-12-01.json')] },
  });
}

beforeEach(async () => {
  await vault.unlock({ userId: 'backup-ui', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  vi.mocked(backup.getLastBackupAt).mockResolvedValue(undefined);
  vi.mocked(backup.exportBackup).mockResolvedValue(new Blob(['{}'], { type: 'application/json' }));
  vi.mocked(backup.readBackup).mockResolvedValue(payload);
  vi.mocked(backup.importBackup).mockResolvedValue({
    records: 4,
    documents: 1,
    skippedReceipts: [],
  });
});

afterEach(async () => {
  vi.clearAllMocks();
  clearToasts();
  await vault.lock();
  await wipeLocal();
  useEntities.getState().reset();
});

describe('BackupScreen — export', () => {
  it('describes the backup password strength in words, tied to the field', async () => {
    const user = renderScreen();
    const field = await screen.findByLabelText(b.passwordLabel);
    expect(field).toHaveAccessibleDescription(expect.stringContaining(b.passwordAdvice));
    await user.type(field, 'parolacuzece');
    expect(field).toHaveAccessibleDescription(expect.stringContaining(b.strength.acceptabila));
    await user.type(field, '-Verde-7');
    expect(field).toHaveAccessibleDescription(expect.stringContaining(b.strength.buna));
  });

  it('announces the encrypting phase while the file is being sealed', async () => {
    let finish: (blob: Blob) => void = () => {};
    vi.mocked(backup.exportBackup).mockImplementation(async (_pw, onProgress) => {
      onProgress?.(1, 2, 'encrypting');
      return new Promise<Blob>((resolve) => (finish = resolve));
    });
    const user = renderScreen();
    await user.type(await screen.findByLabelText(b.passwordLabel), PASSWORD);
    await user.type(screen.getByLabelText(b.passwordRepeatLabel), PASSWORD);
    await user.click(screen.getByRole('button', { name: b.exportAction }));
    expect(await screen.findByText(b.encrypting)).toBeVisible();
    finish(new Blob(['{}']));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalled());
  });

  it('needs a matching backup password of at least 10 characters, then downloads the file', async () => {
    const user = renderScreen();
    expect(await screen.findByText(b.noBackupYet)).toBeVisible();
    expect(screen.getByText(b.passwordWarning)).toBeVisible();
    const exportButton = screen.getByRole('button', { name: b.exportAction });
    expect(exportButton).toBeDisabled();

    await user.type(screen.getByLabelText(b.passwordLabel), 'scurta');
    await user.type(screen.getByLabelText(b.passwordRepeatLabel), 'scurta');
    expect(exportButton).toBeDisabled();
    await user.clear(screen.getByLabelText(b.passwordLabel));
    await user.clear(screen.getByLabelText(b.passwordRepeatLabel));
    await user.type(screen.getByLabelText(b.passwordLabel), PASSWORD);
    await user.type(screen.getByLabelText(b.passwordRepeatLabel), PASSWORD + 'x');
    expect(exportButton).toBeDisabled();
    await user.type(screen.getByLabelText(b.passwordRepeatLabel), '{Backspace}');
    expect(exportButton).toBeEnabled();

    vi.mocked(backup.getLastBackupAt).mockResolvedValue('2026-12-14T09:00:00.000Z');
    await user.click(exportButton);
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(vi.mocked(backup.exportBackup).mock.calls[0]?.[0]).toBe(PASSWORD);
    expect(backup.markBackupSaved).toHaveBeenCalledTimes(1);
    expect(vi.mocked(downloadBlob).mock.calls[0]?.[1]).toBe('Backup-Terafolio-2026-12-14.json');
    expect(await screen.findByText(b.exported)).toBeVisible();
    expect(await screen.findByText(b.lastBackup('14.12.2026, 11:00'))).toBeVisible();
    expect(screen.getByLabelText(b.passwordLabel)).toHaveValue('');
  });

  it.each([
    [false, /^Documentul „scan\.pdf” din dosarul #001 · AB nu a putut fi descărcat/],
    [true, /^Documentul „scan\.pdf” din dosarul #001 · AB nu mai este pe server/],
  ])('names the unavailable document and downloads nothing (gone: %s)', async (gone, text) => {
    vi.mocked(backup.exportBackup).mockRejectedValue(
      Object.assign(new backup.DocumentUnavailableError('id', [], undefined), {
        documentName: 'scan.pdf',
        dossier: '#001 · AB',
        gone,
      }),
    );
    const user = renderScreen();
    await user.type(await screen.findByLabelText(b.passwordLabel), PASSWORD);
    await user.type(screen.getByLabelText(b.passwordRepeatLabel), PASSWORD);
    await user.click(screen.getByRole('button', { name: b.exportAction }));
    expect(await screen.findByText(text)).toBeVisible();
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});

describe('BackupScreen — import', () => {
  it('merges by default and reports what was added', async () => {
    const user = renderScreen();
    chooseFile();
    await user.type(screen.getByLabelText(b.importPasswordLabel), PASSWORD);
    expect(screen.getByRole('radio', { name: b.modeMerge })).toBeChecked();
    await user.click(screen.getByRole('button', { name: b.importAction }));
    await waitFor(() =>
      expect(backup.importBackup).toHaveBeenCalledWith(payload, 'merge', expect.any(Function)),
    );
    expect(await screen.findByText(b.imported(4, 1))).toBeVisible();
  });

  it('names the receipts left out because their number is taken', async () => {
    vi.mocked(backup.importBackup).mockResolvedValueOnce({
      records: 4,
      documents: 1,
      skippedReceipts: ['TF 0001', 'TF 0002'],
    });
    const user = renderScreen();
    chooseFile();
    await user.type(screen.getByLabelText(b.importPasswordLabel), PASSWORD);
    await user.click(screen.getByRole('button', { name: b.importAction }));
    expect(await screen.findByText(/TF 0001, TF 0002/)).toBeVisible();
  });

  it('asks for confirmation before replacing everything', async () => {
    const user = renderScreen();
    chooseFile();
    await user.type(screen.getByLabelText(b.importPasswordLabel), PASSWORD);
    await user.click(screen.getByRole('radio', { name: b.modeReplace }));
    await user.click(screen.getByRole('button', { name: b.importAction }));
    const dialog = within(screen.getByRole('dialog'));
    expect(backup.importBackup).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: b.replaceConfirm }));
    await waitFor(() =>
      expect(backup.importBackup).toHaveBeenCalledWith(payload, 'replace', expect.any(Function)),
    );
  });

  it('explains a wrong password or a foreign file and changes nothing', async () => {
    const user = renderScreen();
    chooseFile();
    await user.type(screen.getByLabelText(b.importPasswordLabel), PASSWORD);
    vi.mocked(backup.readBackup).mockRejectedValueOnce(Error('backup_wrong_password'));
    await user.click(screen.getByRole('button', { name: b.importAction }));
    expect(await screen.findByText(b.wrongPassword)).toBeVisible();
    vi.mocked(backup.readBackup).mockRejectedValueOnce(Error('backup_invalid'));
    await user.click(screen.getByRole('button', { name: b.importAction }));
    expect(await screen.findByText(b.invalidFile)).toBeVisible();
    expect(backup.importBackup).not.toHaveBeenCalled();
  });
});

describe('BackupBanner', () => {
  function renderBanner() {
    render(
      <MemoryRouter>
        <BackupBanner />
      </MemoryRouter>,
    );
    return userEvent.setup();
  }
  function addClient() {
    useEntities.getState().create('client', uuid7(), {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'BN',
      startDate: '2026-03-01',
    });
  }

  it('warns when the last backup is older than 30 days and links to the backup screen', async () => {
    addClient();
    vi.mocked(backup.getLastBackupAt).mockResolvedValue('2026-11-01T10:00:00.000Z');
    renderBanner();
    expect(await screen.findByText(b.bannerStale)).toBeVisible();
    expect(screen.getByRole('link', { name: b.bannerAction })).toHaveAttribute(
      'href',
      '/setari/backup',
    );
  });

  it('stays hidden for a recent backup and for an account without dossiers', async () => {
    vi.mocked(backup.getLastBackupAt).mockResolvedValue(undefined);
    renderBanner();
    await waitFor(() => expect(backup.getLastBackupAt).toHaveBeenCalled());
    expect(screen.queryByText(b.bannerNever)).toBeNull();

    addClient();
    vi.mocked(backup.getLastBackupAt).mockResolvedValue('2026-12-10T10:00:00.000Z');
    renderBanner();
    await waitFor(() =>
      expect(vi.mocked(backup.getLastBackupAt).mock.calls.length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.queryByText(b.bannerStale)).toBeNull();
    expect(screen.queryByText(b.bannerNever)).toBeNull();
  });

  it('hides as soon as a backup made on another device syncs into the profile', async () => {
    addClient();
    vi.mocked(backup.getLastBackupAt).mockResolvedValue('2026-11-01T10:00:00.000Z');
    renderBanner();
    expect(await screen.findByText(b.bannerStale)).toBeVisible();
    vi.mocked(backup.getLastBackupAt).mockResolvedValue('2026-12-14T08:00:00.000Z');
    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-12-14T08:00:00.000Z' });
    await waitFor(() => expect(screen.queryByText(b.bannerStale)).toBeNull());
  });

  it('snoozes for 7 days, remembered in the local database', async () => {
    addClient();
    const user = renderBanner();
    await user.click(await screen.findByRole('button', { name: b.bannerSnooze }));
    expect(screen.queryByText(b.bannerNever)).toBeNull();
    const row = await localDb.meta.get('backupBannerSnoozedUntil');
    expect(row?.value).toBe('2026-12-21');
  });
});
