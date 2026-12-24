import 'fake-indexeddb/auto';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  uuid7,
  type AppointmentData,
  type AppointmentStatus,
} from '@terafolio/shared';
import { updateAppointmentOccurrence } from '../../local/appointments';
import { localDb, wipeLocal } from '../../local/db';
import { selectAppointment, selectClients, useEntities } from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { Reminders } from './Reminders';

const today = '2027-01-05';
const tomorrow = '2027-01-06';
function dossier(code: string, number: number, displayName: string) {
  return useEntities.getState().create('client', uuid7(), {
    ...CLIENT_DEFAULTS,
    code,
    number,
    numberProvisional: false,
    startDate: '2026-01-01',
    displayName,
  }).id;
}
function book(
  clientId: string,
  date: string,
  startTime: string,
  status: AppointmentStatus = 'programata',
  patch: Partial<AppointmentData> = {},
) {
  return useEntities.getState().create('appointment', uuid7(), {
    clientId,
    date,
    startTime,
    durationMin: 50,
    status,
    sessionId: null,
    series: null,
    tz: DEFAULT_APPOINTMENT_TZ,
    overrides: {},
    note: 'Notă privată',
    ...patch,
  }).id;
}
const marks = (id: string) => selectAppointment(useEntities.getState(), id)?.data.reminders;
function Fixture({ hidden = false }) {
  const records = useEntities((state) => state.records);
  const clients = useMemo(
    () => new Map(selectClients({ records }).map((c) => [c.id, c])),
    [records],
  );
  const who = (id: string) => {
    const c = clients.get(id)?.data;
    return hidden ? c?.code : c?.displayName;
  };
  return <Reminders today={today} clients={clients} who={who} />;
}
const section = () => screen.getByRole('region', { name: /^Mementouri/ });
const link = (name: RegExp) => within(section()).getByRole('link', { name });

describe('mementouri pentru ședințele de mâine', () => {
  let ana: string, bogdan: string;
  beforeEach(async () => {
    await vault.unlock({
      userId: 'reminders-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    ana = dossier('AM', 1, 'Ana Exemplu');
    bogdan = dossier('BD', 2, 'Bogdan Exemplu');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
    await localDb.open();
  });

  it('pregătește mesajul fiecărui client dintr-o singură apăsare, fără date despre el', async () => {
    const user = userEvent.setup();
    book(bogdan, tomorrow, '12:00', 'confirmata');
    const first = book(ana, tomorrow, '10:00');
    book(ana, tomorrow, '15:00', 'anulata');
    book(ana, today, '18:00');
    render(<Fixture />);
    expect(section()).toHaveAccessibleName('Mementouri pentru mâine');
    expect(within(section()).getByText('0 din 2')).toBeVisible();
    const links = within(section()).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual([
      'Memento în WhatsApp · Ana Exemplu, 10:00',
      'Memento în WhatsApp · Bogdan Exemplu, 12:00',
    ]);
    const send = link(/Ana Exemplu/);
    expect(send).toHaveAttribute(
      'href',
      'https://wa.me/?text=' +
        encodeURIComponent('Bună ziua! Vă reamintesc de programarea din 06.01.2027, la ora 10:00.'),
    );
    expect(send).toHaveAttribute('target', '_blank');
    expect(send).toHaveAttribute('rel', 'noopener noreferrer');
    expect(send).toHaveAttribute('referrerpolicy', 'no-referrer');
    send.addEventListener('click', (event) => event.preventDefault());
    await user.click(send);
    expect(within(section()).getByText('1 din 2')).toBeVisible();
    expect(within(section()).getByText(/10:00 · memento pregătit/)).toBeVisible();
    expect(marks(first)).toEqual({ [tomorrow]: tomorrow + ' 10:00' });
    // It can be opened again, from the same place.
    expect(link(/Ana Exemplu/)).toBe(send);
  });

  it('cere din nou memento pentru o ședință mutată și uită zilele trecute', async () => {
    const user = userEvent.setup();
    const weekly = book(ana, '2026-12-30', '10:00', 'programata', {
      series: { freq: 'weekly', until: null, count: null },
      reminders: { '2026-12-30': '2026-12-30 10:00' },
    });
    render(<Fixture />);
    const send = link(/Ana Exemplu, 10:00/);
    send.addEventListener('click', (event) => event.preventDefault());
    await user.click(send);
    expect(marks(weekly)).toEqual({ [tomorrow]: tomorrow + ' 10:00' });
    act(() => updateAppointmentOccurrence(weekly, tomorrow, { startTime: '11:00' }));
    expect(link(/Ana Exemplu, 11:00/)).toBeVisible();
    expect(within(section()).getByText('0 din 1')).toBeVisible();
  });

  it('când mâine e liber, pregătește următoarea zi cu ședințe, dar nu mai departe de trei zile', () => {
    const id = book(ana, '2027-01-08', '09:00');
    const { unmount } = render(<Fixture />);
    expect(section()).toHaveAccessibleName('Mementouri pentru vineri');
    unmount();
    useEntities.getState().put('appointment', id, { date: '2027-01-09' });
    render(<Fixture />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('rămâne un singur rând după ce toate au fost pregătite', async () => {
    const user = userEvent.setup();
    book(ana, tomorrow, '10:00');
    const view = render(<Fixture />);
    const send = link(/Ana Exemplu/);
    send.addEventListener('click', (event) => event.preventDefault());
    await user.click(send);
    // Nothing jumps away under the finger; the next visit is quiet.
    expect(link(/Ana Exemplu/)).toBeVisible();
    view.unmount();
    render(<Fixture />);
    expect(within(section()).queryByRole('link')).toBeNull();
    await user.click(within(section()).getByRole('button', { name: /1 din 1/ }));
    expect(link(/Ana Exemplu/)).toBeVisible();
  });

  it('copiază mesajul pentru alte aplicații și respectă numele ascunse', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const id = book(ana, tomorrow, '10:00');
    render(<Fixture hidden />);
    expect(screen.queryByText(/Ana Exemplu/)).toBeNull();
    await user.click(
      within(section()).getByRole('button', { name: 'Copiază mementoul · AM, 10:00' }),
    );
    expect(write).toHaveBeenCalledExactlyOnceWith(
      'Bună ziua! Vă reamintesc de programarea din 06.01.2027, la ora 10:00.',
    );
    expect(marks(id)).toEqual({ [tomorrow]: tomorrow + ' 10:00' });
  });
});
