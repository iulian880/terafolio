import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type AppointmentData,
  type ClientData,
} from '@terafolio/shared';
import { api } from '../../api/client';
import * as downloadMod from '../../lib/download';
import { icsFilename } from '../../lib/ics-export';
import { createAppointmentRecord, updateAppointmentOccurrence } from '../../local/appointments';
import { localDb, wipeLocal } from '../../local/db';
import { createSessionRecord } from '../../local/numbering';
import {
  selectAllSessions,
  selectAppointment,
  selectAppointments,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { fmtCount, t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { AppointmentSheet } from './AppointmentSheet';
import { deleteWithUndo } from './delete-with-undo';
import { IcsExportDialog } from './IcsExportDialog';

function must<T>(value: T | null | undefined, label = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

function seedClient(overrides: Partial<ClientData> = {}, id = uuid7()): ClientRecord {
  return useEntities.getState().create('client', id, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-04-01',
    fee: 250,
    ...overrides,
  });
}

function seedAppointment(clientId: string, overrides: Partial<AppointmentData> = {}) {
  const id = createAppointmentRecord({
    clientId,
    date: overrides.date ?? '2026-05-11',
    startTime: overrides.startTime ?? '10:00',
    durationMin: overrides.durationMin ?? 50,
    status: overrides.status ?? 'programata',
    note: overrides.note ?? '',
    series: overrides.series ?? null,
    tz: overrides.tz ?? DEFAULT_APPOINTMENT_TZ,
  });
  return must(selectAppointment(useEntities.getState(), id), 'seeded appointment');
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderWithRouter(ui: React.ReactNode, initialEntry = '/calendar') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastRegion />
      <Routes>
        <Route
          path="*"
          element={
            <>
              <LocationProbe />
              {ui}
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsText(blob);
  });
}

describe('AppointmentSheet & IcsExportDialog', () => {
  beforeEach(async () => {
    await vault.unlock({
      userId: 'appt-sheet-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useEntities.getState().create('profile', PROFILE_ID, {
      ...PROFILE_DEFAULTS,
      therapistName: 'Dr. Ioana Pop',
      defaultDurationMin: 50,
      defaultFee: 250,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    clearToasts();
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
  });

  it('întoarce programarea doar după salvarea locală cu data și ora preselectate', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const saved = vi.fn();
    renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={vi.fn()}
        defaultClientId={client.id}
        defaultDate="2097-01-07"
        defaultStartTime="17:15"
        defaultDurationMin={75}
        onSaved={saved}
      />,
    );
    expect(saved).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: t.common.save }));
    const appt = selectAppointments(useEntities.getState())[0];
    expect(appt?.data.durationMin).toBe(75);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(saved).toHaveBeenCalledWith({
      id: appt?.id,
      clientId: client.id,
      date: '2097-01-07',
      startTime: '17:15',
    });
  });

  it('așteaptă scrierea pe dispozitiv și reîncearcă același id dacă salvarea rămâne în coadă', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const saved = vi.fn(),
      close = vi.fn();
    let finish!: () => void;
    vi.spyOn(saveQueue, 'flush').mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={close} onSaved={saved} defaultClientId={client.id} />,
    );
    await user.click(screen.getByRole('button', { name: t.common.save }));
    const id = must(selectAppointments(useEntities.getState())[0]).id;
    expect(saved).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByText(t.calendar.toasts.created)).toBeNull();
    await act(async () => finish());
    expect(await screen.findByText(t.sync.failedSave)).toBeVisible();
    expect(screen.queryByText('Suprapunere')).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: t.common.retry }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(selectAppointments(useEntities.getState()).map((a) => a.id)).toEqual([id]);
    expect(await localDb.records.get(id)).toBeDefined();
  });

  it('nu anunță salvarea după demontarea ferestrei', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const saved = vi.fn(),
      close = vi.fn();
    let finish!: () => void;
    const flush = saveQueue.flush;
    vi.spyOn(saveQueue, 'flush').mockImplementationOnce(
      (id) =>
        new Promise<void>((resolve) => {
          finish = () => resolve(flush(id));
        }),
    );
    const view = renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={close} onSaved={saved} defaultClientId={client.id} />,
    );
    await user.click(screen.getByRole('button', { name: t.common.save }));
    view.unmount();
    await act(async () => {
      finish();
      await flush();
    });
    expect(saved).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('oferă doar la cerere un mesaj fără identificatori și un export .ics individual', async () => {
    const user = userEvent.setup();
    const download = vi.spyOn(downloadMod, 'downloadBlob').mockImplementation(() => {});
    const client = seedClient({ displayName: 'Nume privat', code: 'ABCD' });
    const record = seedAppointment(client.id, { note: 'Notă privată' });
    const occ = must(
      expandAppointmentOccurrences(record.id, record.data, record.data.date, record.data.date)[0],
    );
    renderWithRouter(<AppointmentSheet isOpen onOpenChange={vi.fn()} occurrence={occ} />);
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Memento și calendar extern' }));
    const href = new URL(must(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')));
    expect(href.origin + href.pathname).toBe('https://wa.me/');
    expect([...href.searchParams.keys()]).toEqual(['text']);
    expect(href.searchParams.get('text')).toContain('10:00');
    expect(href.searchParams.get('text')).not.toMatch(/ABCD|privat|001|terap/i);
    expect(download).not.toHaveBeenCalled();
    // The list in "Astăzi" must not ask for the same reminder again.
    await user.click(screen.getByRole('link', { name: /WhatsApp/ }));
    const { date, startTime } = record.data;
    expect(selectAppointment(useEntities.getState(), record.id)?.data.reminders).toEqual({
      [date]: date + ' ' + startTime,
    });
    await user.click(screen.getByRole('button', { name: 'Descarcă programarea (.ics)' }));
    const ics = await readBlobText(must(download.mock.calls[0]?.[0]));
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).not.toMatch(/ABCD|privat/i);
    fireEvent.change(screen.getByLabelText(t.calendar.fields.startTime), {
      target: { value: '12:00' },
    });
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  it('avertizează la suprapuneri, propune ore disponibile și permite salvarea la ora inițială', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    seedAppointment(client.id, { date: '2037-01-19', note: 'Detaliu privat' });
    const close = vi.fn();
    renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={close}
        defaultClientId={client.id}
        defaultDate="2037-01-12"
      />,
    );
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByText('Suprapunere')).not.toBeInTheDocument();
    await user.selectOptions(dialog.getByLabelText(t.calendar.recurrenceLabel), 'weekly');
    expect(dialog.getByText('Suprapunere')).toBeVisible();
    expect(dialog.queryByText('Detaliu privat')).not.toBeInTheDocument();
    const times = within(dialog.getByRole('group', { name: 'Ore libere' }));
    await user.click(times.getByRole('button', { name: '11:00' }));
    expect(dialog.getByLabelText(t.calendar.fields.startTime)).toHaveValue('11:00');
    expect(dialog.queryByText('Suprapunere')).not.toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(t.calendar.fields.startTime), {
      target: { value: '10:00' },
    });
    expect(dialog.getByText('Suprapunere')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: t.common.save }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(selectAppointments(useEntities.getState())).toHaveLength(2);
  });

  it('validates fields and creates a single appointment persisted in store and IndexedDB', async () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={onOpenChange}
        defaultDate="2026-05-15"
        defaultStartTime="11:30"
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(t.calendar.newAppointmentTitle)).toBeVisible();

    // Submit without selecting client -> shows validation error
    await user.click(within(dialog).getByRole('button', { name: t.common.save }));
    expect(within(dialog).getByText(t.calendar.validation.clientRequired)).toBeVisible();
    expect(selectAppointments(useEntities.getState())).toHaveLength(0);

    // Select client, enter invalid duration -> shows duration error
    await user.selectOptions(within(dialog).getByLabelText(t.calendar.fields.client), client.id);
    const durationInput = within(dialog).getByLabelText(t.calendar.fields.duration);
    await user.clear(durationInput);
    await user.type(durationInput, '5');
    await user.click(within(dialog).getByRole('button', { name: t.common.save }));
    expect(within(dialog).getByText(t.calendar.validation.durationRange)).toBeVisible();

    // Fix duration, add note, save
    await user.clear(durationInput);
    await user.type(durationInput, '60');
    await user.type(
      within(dialog).getByLabelText(t.calendar.fields.note),
      'Confirmare telefonică cu o zi înainte',
    );
    await user.click(within(dialog).getByRole('button', { name: t.common.save }));

    const all = selectAppointments(useEntities.getState());
    expect(all).toHaveLength(1);
    const created = must(all[0], 'created appointment');
    expect(created.data).toMatchObject({
      clientId: client.id,
      date: '2026-05-15',
      startTime: '11:30',
      durationMin: 60,
      status: 'programata',
      note: 'Confirmare telefonică cu o zi înainte',
      series: null,
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    await saveQueue.flush();
    const persisted = must(await localDb.records.get(created.id), 'persisted record');
    const env = must(persisted.env, 'encrypted envelope');
    const decrypted = await vault.decrypt(persisted.id, env);
    expect(decrypted.kind).toBe('appointment');
    expect(decrypted.data).toMatchObject({
      clientId: client.id,
      date: '2026-05-15',
      startTime: '11:30',
      durationMin: 60,
      note: 'Confirmare telefonică cu o zi înainte',
    });
  });

  it('creates a weekly recurring appointment with occurrence count', async () => {
    const client = seedClient({ number: 2, code: 'BC' });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={onOpenChange}
        defaultClientId={client.id}
        defaultDate="2026-05-11"
        defaultStartTime="09:00"
      />,
    );

    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(t.calendar.recurrenceLabel), 'weekly');
    await user.selectOptions(within(dialog).getByLabelText(t.calendar.seriesEndLabel), 'count');
    const countInput = within(dialog).getByLabelText(t.calendar.seriesCountLabel);
    await user.clear(countInput);
    await user.type(countInput, '8');

    await user.click(within(dialog).getByRole('button', { name: t.common.save }));

    const all = selectAppointments(useEntities.getState());
    expect(all).toHaveLength(1);
    const created = must(all[0], 'created recurring appointment');
    expect(created.data.series).toEqual({
      freq: 'weekly',
      until: null,
      count: 8,
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('edits a single occurrence vs whole series for a recurring appointment', async () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, {
      date: '2026-05-04',
      startTime: '10:00',
      durationMin: 50,
      note: 'Notă serie',
      series: { freq: 'weekly', until: null, count: 4 },
    });

    const occurrences = expandAppointmentOccurrences(
      appt.id,
      appt.data,
      '2026-05-01',
      '2026-05-31',
    );
    const secondOcc = must(occurrences[1], 'second occurrence'); // 2026-05-11
    expect(secondOcc.originalDate).toBe('2026-05-11');

    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    // 1. Edit ONLY this occurrence (default scope)
    const { unmount } = renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={onOpenChange} occurrence={secondOcc} />,
    );

    const dialog = screen.getByRole('dialog');
    const scopeGroup = within(dialog).getByRole('radiogroup', { name: t.calendar.editScopeLabel });
    const singleRadio = within(scopeGroup).getByRole('radio', {
      name: t.calendar.editScope.single,
    });
    const seriesRadio = within(scopeGroup).getByRole('radio', {
      name: t.calendar.editScope.series,
    });
    expect(singleRadio).toHaveAttribute('aria-checked', 'true');
    expect(seriesRadio).toHaveAttribute('aria-checked', 'false');

    const timeInput = within(dialog).getByLabelText(t.calendar.fields.startTime);
    fireEvent.change(timeInput, { target: { value: '14:00' } });
    const noteInput = within(dialog).getByLabelText(t.calendar.fields.note);
    await user.clear(noteInput);
    await user.type(noteInput, 'Mutată după-amiază');

    await user.click(within(dialog).getByRole('button', { name: t.common.save }));

    const afterSingle = must(selectAppointment(useEntities.getState(), appt.id), 'after single');
    expect(afterSingle.data.startTime).toBe('10:00');
    expect(afterSingle.data.note).toBe('Notă serie');
    expect(afterSingle.data.overrides['2026-05-11']).toMatchObject({
      startTime: '14:00',
      note: 'Mutată după-amiază',
    });
    unmount();

    // 2. Reopen and switch to "Toată seria"
    const updatedOccs = expandAppointmentOccurrences(
      afterSingle.id,
      afterSingle.data,
      '2026-05-01',
      '2026-05-31',
    );
    renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={onOpenChange}
        occurrence={must(updatedOccs[1], 'updated second occurrence')}
      />,
    );

    const dialog2 = screen.getByRole('dialog');
    // Initially in occurrence scope, note is the override note
    expect(within(dialog2).getByLabelText(t.calendar.fields.note)).toHaveValue(
      'Mutată după-amiază',
    );

    // Switch to whole series -> fields switch to series base values
    await user.click(within(dialog2).getByRole('radio', { name: t.calendar.editScope.series }));
    expect(within(dialog2).getByLabelText(t.calendar.fields.date)).toHaveValue('2026-05-04');
    expect(within(dialog2).getByLabelText(t.calendar.fields.startTime)).toHaveValue('10:00');
    expect(within(dialog2).getByLabelText(t.calendar.fields.note)).toHaveValue('Notă serie');

    const durInput2 = within(dialog2).getByLabelText(t.calendar.fields.duration);
    await user.clear(durInput2);
    await user.type(durInput2, '75');
    await user.click(within(dialog2).getByRole('button', { name: t.common.save }));

    const afterSeries = must(selectAppointment(useEntities.getState(), appt.id), 'after series');
    expect(afterSeries.data.durationMin).toBe(75);
  });

  it('protejează clientul programării și când legătura vine inițial doar din protocol', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
    const user = userEvent.setup();
    const client = seedClient();
    seedClient({ number: 2, code: 'ZX' });
    const appointment = seedAppointment(client.id);
    await createSessionRecord(client.id, { appointmentId: appointment.id });
    const occurrence = must(
      expandAppointmentOccurrences(appointment.id, appointment.data, '2026-05-01', '2026-05-31')[0],
    );
    const saved = vi.fn();
    renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={vi.fn()} onSaved={saved} occurrence={occurrence} />,
    );
    const selector = screen.getByLabelText(t.calendar.fields.client);
    expect(selector).toBeDisabled();
    expect(selector).toHaveValue(client.id);
    expect(selector).toHaveAccessibleDescription(/deja un protocol/);
    fireEvent.change(screen.getByLabelText(t.calendar.fields.startTime), {
      target: { value: '13:30' },
    });
    await user.click(screen.getByRole('button', { name: t.common.save }));
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: client.id, startTime: '13:30' }),
    );
  });

  it('blochează schimbarea clientului întregii serii dacă altă dată are deja un protocol', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    seedClient({ number: 2, code: 'BL' });
    const appointment = seedAppointment(client.id, {
      series: { freq: 'weekly', until: null, count: 3 },
    });
    // The appointment may arrive before the linked session during sync.
    useEntities.getState().put('appointment', appointment.id, {
      overrides: { '2026-05-18': { sessionId: uuid7(), hlc: vault.hlc.tick() } },
    });
    const occurrence = must(
      expandAppointmentOccurrences(appointment.id, appointment.data, '2026-05-01', '2026-05-31')[0],
    );
    renderWithRouter(<AppointmentSheet isOpen onOpenChange={vi.fn()} occurrence={occurrence} />);
    await user.click(screen.getByRole('radio', { name: t.calendar.editScope.series }));
    expect(screen.getByLabelText(t.calendar.fields.client)).toBeDisabled();
    expect(screen.getByLabelText(t.calendar.fields.client)).toHaveAccessibleDescription(
      /Seria are deja un protocol/,
    );
  });

  it('nu permite deschiderea unui protocol legat eronat de alt dosar', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
    const original = seedClient();
    const other = seedClient({ number: 2, code: 'BC' });
    const appointment = seedAppointment(original.id);
    const sessionId = await createSessionRecord(other.id, { appointmentId: appointment.id });
    useEntities.getState().put('appointment', appointment.id, { sessionId });
    const occurrence = must(
      expandAppointmentOccurrences(appointment.id, appointment.data, '2026-05-01', '2026-05-31')[0],
    );
    renderWithRouter(<AppointmentSheet isOpen onOpenChange={vi.fn()} occurrence={occurrence} />);
    expect(screen.getByText(/Protocolul nu corespunde programării/)).toBeVisible();
    expect(screen.queryByRole('button', { name: t.calendar.actions.openProtocol })).toBeNull();
    expect(
      screen.queryByRole('button', { name: t.calendar.actions.markAndOpenProtocol }),
    ).toBeNull();
    expect(screen.getByTestId('location')).toHaveTextContent('/calendar');
  });

  it('reverifică legătura dacă un protocol apare după alegerea unui alt client', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const other = seedClient({ number: 2, code: 'CC' });
    const appointment = seedAppointment(client.id);
    const occurrence = must(
      expandAppointmentOccurrences(appointment.id, appointment.data, '2026-05-01', '2026-05-31')[0],
    );
    const saved = vi.fn();
    renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={vi.fn()} onSaved={saved} occurrence={occurrence} />,
    );
    await user.selectOptions(screen.getByLabelText(t.calendar.fields.client), other.id);
    expect(
      screen.getByRole('button', { name: t.calendar.actions.markAndOpenProtocol }),
    ).toBeDisabled();
    act(() => {
      useEntities.getState().put('appointment', appointment.id, { sessionId: uuid7() });
    });
    expect(screen.getByLabelText(t.calendar.fields.client)).toBeDisabled();
    expect(screen.getByRole('button', { name: t.common.save })).toBeDisabled();
    fireEvent.submit(must(screen.getByLabelText(t.calendar.fields.client).closest('form')));
    expect(saved).not.toHaveBeenCalled();
    expect(selectAppointment(useEntities.getState(), appointment.id)?.data.clientId).toBe(
      client.id,
    );
  });

  it('marks attendance, creates linked session on first click, and opens existing session on reopen without duplicate', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, {
      date: '2026-05-18',
      startTime: '12:00',
      status: 'confirmata',
    });
    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, '2026-05-01', '2026-05-31')[0],
      'occurrence',
    );
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    const { unmount } = renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={onOpenChange} occurrence={occ} />,
    );

    const dialog = screen.getByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', {
        name: /Marchează efectuată și deschide protocolul/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toMatch(/^\/protocoale\/.+$/);
    });

    const sessions = selectAllSessions(useEntities.getState());
    expect(sessions).toHaveLength(1);
    const createdSession = must(sessions[0], 'created session');
    expect(createdSession.data.date).toBe('2026-05-18');
    expect(createdSession.data.appointmentId).toBe(appt.id);
    expect(screen.getByTestId('location').textContent).toBe(`/protocoale/${createdSession.id}`);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    const updatedAppt = must(selectAppointment(useEntities.getState(), appt.id), 'updated appt');
    expect(updatedAppt.data.status).toBe('efectuata');
    expect(updatedAppt.data.sessionId).toBe(createdSession.id);
    unmount();

    // Reopen sheet -> shows "Deschide protocolul" and navigates without duplicating session
    const updatedOcc = must(
      expandAppointmentOccurrences(updatedAppt.id, updatedAppt.data, '2026-05-01', '2026-05-31')[0],
      'updated occurrence',
    );
    renderWithRouter(
      <AppointmentSheet isOpen onOpenChange={onOpenChange} occurrence={updatedOcc} />,
    );

    const dialog2 = screen.getByRole('dialog');
    expect(within(dialog2).getByLabelText(t.calendar.fields.client)).toBeDisabled();
    await user.click(
      within(dialog2).getByRole('button', { name: t.calendar.actions.openProtocol }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe(`/protocoale/${createdSession.id}`);
    });
    expect(selectAllSessions(useEntities.getState())).toHaveLength(1);
  });

  it('shows danger toast without closing sheet when markAttendanceAndOpenProtocol fails', async () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, { date: '2026-05-19', status: 'programata' });
    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, '2026-05-01', '2026-05-31')[0],
      'occurrence',
    );
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    vi.spyOn(saveQueue, 'flush').mockRejectedValueOnce(new Error('storage failed'));
    vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });

    renderWithRouter(<AppointmentSheet isOpen onOpenChange={onOpenChange} occurrence={occ} />);

    const dialog = screen.getByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: t.calendar.actions.markAndOpenProtocol }),
    );

    await waitFor(() => {
      expect(screen.getByText(t.command.createError)).toBeVisible();
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('anulează ștergerea unei excepții fără să piardă alte modificări din serie', async () => {
    const client = seedClient();
    const appt = seedAppointment(client.id, {
      date: '2026-05-04',
      series: { freq: 'weekly', until: null, count: 3 },
    });
    const first = '2026-05-04';
    const second = '2026-05-11';
    updateAppointmentOccurrence(appt.id, first, {
      date: '2026-05-06',
      startTime: '11:45',
      note: 'Excepție',
    });
    await saveQueue.flush();
    const before = must(selectAppointment(useEntities.getState(), appt.id));
    const occ = must(
      expandAppointmentOccurrences(appt.id, before.data, '2026-05-01', '2026-05-31')[0],
    );
    const user = userEvent.setup();
    renderWithRouter(<div />);
    act(() => deleteWithUndo(occ));
    expect(selectAppointment(useEntities.getState(), appt.id)?.data.overrides[first]?.deleted).toBe(
      true,
    );
    act(() => updateAppointmentOccurrence(appt.id, second, { startTime: '15:00' }));
    await user.click(screen.getByRole('button', { name: 'Anulează' }));
    await saveQueue.flush();
    const restored = must(selectAppointment(useEntities.getState(), appt.id));
    expect(restored.data.overrides[first]).toEqual(before.data.overrides[first]);
    expect(restored.data.overrides[second]?.startTime).toBe('15:00');
    const encrypted = must((await localDb.records.get(appt.id))?.env);
    expect((await vault.decrypt(appt.id, encrypted)).data).toEqual(restored.data);
  });

  it.each([false, true])('restabilește programarea cu același ID (serie %s)', async (series) => {
    const client = seedClient();
    const appt = seedAppointment(client.id, {
      series: series ? { freq: 'weekly', until: null, count: 3 } : null,
    });
    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, appt.data.date, appt.data.date)[0],
    );
    renderWithRouter(<div />);
    const user = userEvent.setup();
    act(() => {
      deleteWithUndo(occ, series);
    });
    expect(selectAppointment(useEntities.getState(), appt.id)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Anulează' }));
    await saveQueue.flush();
    expect(selectAppointment(useEntities.getState(), appt.id)).toEqual(appt);
    expect((await localDb.records.get(appt.id))?.deleted).toBe(false);
  });

  it('confirmă ștergerea la blocare și închide opțiunea Anulează', async () => {
    const client = seedClient();
    const appt = seedAppointment(client.id);
    await saveQueue.flush();
    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, appt.data.date, appt.data.date)[0],
    );
    renderWithRouter(<div />);
    act(() => {
      deleteWithUndo(occ);
    });
    expect(screen.getByRole('button', { name: 'Anulează' })).toBeVisible();
    await act(async () => vault.lock());
    expect(screen.queryByRole('button', { name: 'Anulează' })).toBeNull();
    expect((await localDb.records.get(appt.id))?.deleted).toBe(true);
  });

  it.each(['single', 'series'] as const)(
    'deletes only the selected %s scope after confirmation',
    async (scope) => {
      const client = seedClient({ displayName: '  Ana Șerban  ' });
      const appt = seedAppointment(client.id, {
        date: '2026-05-04',
        series: { freq: 'weekly', until: null, count: 3 },
      });
      const dates = (data: AppointmentData) =>
        expandAppointmentOccurrences(appt.id, data, '2026-05-01', '2026-05-31');
      const occ = must(dates(appt.data)[1], 'second occurrence');
      const user = userEvent.setup();
      renderWithRouter(<AppointmentSheet isOpen onOpenChange={vi.fn()} occurrence={occ} />);
      const sheet = within(screen.getByRole('dialog'));
      expect(sheet.getByLabelText(t.calendar.fields.client)).toHaveDisplayValue(
        'Ana Șerban · #001 · AM',
      );
      expect(sheet.queryByRole('button', { name: t.calendar.deleteScopeSeries })).toBeNull();
      if (scope === 'series')
        await user.click(sheet.getByRole('radio', { name: t.calendar.editScope.series }));
      await user.click(
        sheet.getByRole('button', {
          name: scope === 'single' ? t.calendar.deleteScopeSingle : t.calendar.deleteScopeSeries,
        }),
      );
      expect(sheet.getByRole('alert')).toHaveTextContent(
        scope === 'single' ? t.calendar.confirmDeleteOccurrence : t.calendar.confirmDeleteSeries,
      );
      expect(selectAppointment(useEntities.getState(), appt.id)?.data.overrides).toEqual({});
      await user.click(sheet.getByRole('button', { name: t.common.confirm }));
      const row = selectAppointment(useEntities.getState(), appt.id);
      if (scope === 'series') expect(row).toBeUndefined();
      else
        expect(dates(must(row, 'remaining series').data).map((o) => o.originalDate)).toEqual([
          '2026-05-04',
          '2026-05-18',
        ]);
    },
  );

  it('cancels an occurrence with custom confirmation and never calls window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, {
      date: '2026-05-04',
      series: { freq: 'weekly', until: null, count: 3 },
    });
    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, '2026-05-01', '2026-05-31')[1],
      'second occurrence',
    );
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    renderWithRouter(<AppointmentSheet isOpen onOpenChange={onOpenChange} occurrence={occ} />);

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Anulează ocurența/i }));

    // Custom confirmation appears; appointment is not cancelled yet
    expect(
      selectAppointment(useEntities.getState(), appt.id)?.data.overrides[occ.originalDate],
    ).toBeUndefined();

    await user.click(within(dialog).getByRole('button', { name: t.common.confirm }));

    expect(confirmSpy).not.toHaveBeenCalled();
    const updated = must(selectAppointment(useEntities.getState(), appt.id), 'cancelled appt');
    expect(updated.data.status).toBe('programata');
    expect(updated.data.overrides[occ.originalDate]?.status).toBe('anulata');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('displays ConflictBanner for appointment note conflicts and resolves via ConflictSheet', async () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, {
      date: '2026-05-20',
      note: 'Notă locală',
    });

    useEntities.getState().hydrate([
      ...Array.from(useEntities.getState().records.values()).filter((r) => r.id !== appt.id),
      {
        ...appt,
        conflicts: [
          {
            field: 'note',
            value: 'Notă de pe alt dispozitiv',
            detectedAt: 1747735200000,
            hlc: vault.hlc.tick(),
          },
        ],
      },
    ]);

    const occ = must(
      expandAppointmentOccurrences(appt.id, appt.data, '2026-05-01', '2026-05-31')[0],
      'occurrence',
    );
    const user = userEvent.setup();

    renderWithRouter(<AppointmentSheet isOpen onOpenChange={vi.fn()} occurrence={occ} />);

    expect(screen.getByText(t.conflicts.bannerTitle)).toBeVisible();
    await user.click(screen.getByRole('button', { name: t.conflicts.compareAction }));

    // ConflictSheet opens with note label
    expect(screen.getByText(t.conflicts.sheetTitle)).toBeVisible();
    expect(screen.getByRole('heading', { name: t.conflicts.fields.note })).toBeVisible();

    await user.click(screen.getByRole('button', { name: t.conflicts.combineBoth }));

    const resolved = must(selectAppointment(useEntities.getState(), appt.id), 'resolved appt');
    expect(resolved.conflicts).toEqual([]);
    expect(resolved.data.note).toBe('Notă locală\n\nNotă de pe alt dispozitiv');
    expect(screen.queryByText(t.conflicts.bannerTitle)).toBeNull();
  });

  it('IcsExportDialog displays privacy warning, live count, validates range, and downloads anonymized .ics', async () => {
    const c1 = seedClient({ number: 1, code: 'XY', displayName: 'Ana Șerban' });
    const c2 = seedClient({ number: 2, code: 'ZZ' });
    // Eligible appointment
    seedAppointment(c1.id, {
      date: '2026-05-12',
      startTime: '10:00',
      durationMin: 50,
      status: 'confirmata',
      note: 'Secret clinic nu trebuie exportat',
    });
    // Cancelled appointment (must be excluded from count and .ics)
    seedAppointment(c1.id, {
      date: '2026-05-13',
      startTime: '11:00',
      status: 'anulata',
    });
    // Appointment for client that will be deleted (must be excluded)
    seedAppointment(c2.id, {
      date: '2026-05-14',
      startTime: '12:00',
      status: 'programata',
    });
    act(() => {
      useEntities.getState().remove('client', c2.id);
    });

    const downloadSpy = vi.spyOn(downloadMod, 'downloadBlob').mockImplementation(() => {});
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    renderWithRouter(
      <IcsExportDialog
        isOpen
        onOpenChange={onOpenChange}
        defaultFrom="2026-05-01"
        defaultTo="2026-05-31"
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(t.calendar.exportIcsPrivacyWarning)).toBeVisible();
    expect(within(dialog).getByText(fmtCount(1, 'programare', 'programări'))).toBeVisible();

    // Invalid range (from > to) disables download
    const fromInput = within(dialog).getByLabelText(t.financial.dateFrom);
    fireEvent.change(fromInput, { target: { value: '2026-06-15' } });
    const downloadBtn = within(dialog).getByRole('button', { name: t.calendar.exportIcsConfirm });
    expect(downloadBtn).toBeDisabled();

    // Restore valid range and download
    fireEvent.change(fromInput, { target: { value: '2026-05-01' } });
    expect(downloadBtn).toBeEnabled();
    await user.click(downloadBtn);

    expect(downloadSpy).toHaveBeenCalledTimes(1);
    const call = must(downloadSpy.mock.calls[0], 'download call');
    const [blob, filename] = call;
    expect(filename).toBe(icsFilename('2026-05-01', '2026-05-31'));
    const icsText = await readBlobText(blob);
    expect(icsText).toContain('SUMMARY:Ședință #001');
    expect(icsText).not.toContain('XY');
    expect(icsText).not.toContain('Șerban');
    expect(icsText).not.toContain('Secret clinic');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('IcsExportDialog disables download when no eligible appointments exist in range', () => {
    renderWithRouter(
      <IcsExportDialog
        isOpen
        onOpenChange={vi.fn()}
        defaultFrom="2026-07-01"
        defaultTo="2026-07-31"
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(fmtCount(0, 'programare', 'programări'))).toBeVisible();
    expect(
      within(dialog).getByRole('button', { name: t.calendar.exportIcsConfirm }),
    ).toBeDisabled();
  });

  it('renders zero inline style attributes in DOM for AppointmentSheet and IcsExportDialog', () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const { container: c1, unmount: u1 } = renderWithRouter(
      <AppointmentSheet
        isOpen
        onOpenChange={vi.fn()}
        defaultClientId={client.id}
        defaultDate="2026-05-15"
      />,
    );
    expect(document.querySelectorAll('[style]').length).toBe(0);
    expect(c1.querySelectorAll('[style]').length).toBe(0);
    u1();

    const { container: c2, unmount: u2 } = renderWithRouter(
      <IcsExportDialog
        isOpen
        onOpenChange={vi.fn()}
        defaultFrom="2026-05-01"
        defaultTo="2026-05-31"
      />,
    );
    expect(document.querySelectorAll('[style]').length).toBe(0);
    expect(c2.querySelectorAll('[style]').length).toBe(0);
    u2();
  });
});
