import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDaysIso,
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  PROFILE_ID,
  uuid7,
} from '@terafolio/shared';
import { wipeLocal } from '../../local/db';
import {
  selectAppointment,
  selectAppointments,
  selectClient,
  selectScalesForClient,
  useEntities,
} from '../../local/entities';
import { createAppointmentRecord } from '../../local/appointments';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { clearToasts, ToastRegion } from '../../ui';
import { calendarNow } from '../calendar/availability';
import { useBridge } from '../calendar/bridge/service';
import { useInbox } from './inbox';
import type { FilledScale, PatientReply, PublishedPage } from './model';
import * as owner from './owner';
import { PatientReplies } from './PatientReplies';
import { PortalManager } from './PortalManager';

const publishedAt = '2026-01-02T00:00:00.000Z';
const expiresAt = '2097-01-04T00:00:00.000Z';
const reply = (patch: Partial<PatientReply> = {}): PatientReply => ({
  answers: [],
  note: '',
  work: '',
  sentAt: new Date().toISOString(),
  publishedAt,
  ...patch,
});
function info(
  recordId: string,
  mark: string,
  answer: PatientReply,
  visits: PublishedPage['visits'] = [],
): owner.OwnerInfo {
  const env = { v: 1 as const, iv: 'z'.repeat(16), ct: 'B'.repeat(43) };
  const page = { visits, worksheet: null, message: 'Mesajul terapeutului', publishedAt };
  return {
    wire: {
      recordId,
      locator: 'a'.repeat(43),
      wrap: env,
      page: env,
      reply: { ...env, iv: mark.repeat(16) },
      revision: 2,
      expiresAt,
    },
    access: {
      invalidReply: false,
      invite: { code: '01234567', secret: 's'.repeat(43) },
      session: { page, reply: answer, revision: 2, expiresAt },
    },
  };
}
function receive(...rows: owner.OwnerInfo[]) {
  useInbox.setState({
    items: rows.map((row) => ({
      recordId: row.wire.recordId,
      iv: row.wire.reply?.iv ?? '',
      expiresAt,
      info: row,
    })),
  });
}
function dossier(code: string, number: number, displayName?: string) {
  return useEntities.getState().create('client', uuid7(), {
    ...CLIENT_DEFAULTS,
    code,
    number,
    numberProvisional: false,
    startDate: '2026-01-01',
    ...(displayName && { displayName }),
  }).id;
}
function Path() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}
function mount(who: (id: string) => string | undefined) {
  return render(
    <MemoryRouter initialEntries={['/astazi']}>
      <Path />
      <PatientReplies who={who} />
      <ToastRegion />
    </MemoryRouter>,
  );
}

describe('răspunsurile pacienților pe primul ecran', () => {
  let maria: string, andrei: string;
  beforeEach(async () => {
    await vault.unlock({
      userId: 'replies-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    maria = dossier('MP', 1, 'Maria Exemplu');
    andrei = dossier('AC', 2);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
    clearToasts();
  });
  const names = (id: string) => (id === maria ? 'Maria Exemplu' : 'AC');
  /** A visit booked for tomorrow, as the patient sees it. */
  async function booked() {
    const date = addDaysIso(calendarNow().day, 1);
    const row = useEntities.getState().create('appointment', uuid7(), {
      clientId: maria,
      date,
      startTime: '10:00',
      durationMin: 50,
      status: 'programata',
      sessionId: null,
      series: null,
      tz: DEFAULT_APPOINTMENT_TZ,
      overrides: {},
      note: '',
    });
    await saveQueue.flush();
    const [occurrence] = owner.upcoming(useEntities.getState(), maria);
    if (!occurrence) throw Error('missing visit');
    return {
      visit: await owner.publishedVisit(occurrence),
      status: () => selectAppointment(useEntities.getState(), row.id)?.data.status,
    };
  }

  it('nu ocupă loc când nu a răspuns nimeni', () => {
    mount(names);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('arată cine a răspuns și ce cere, fără textul scris de pacient', () => {
    receive(
      info(maria, 'm', reply({ note: 'Text foarte privat' })),
      info(andrei, 'n', reply({ answers: [{ key: 'k'.repeat(43), status: 'reschedule' }] })),
    );
    mount(names);
    const region = screen.getByRole('region', { name: 'Răspunsuri de la pacienți (2)' });
    expect(
      within(region).getByRole('button', { name: /Maria Exemplu.*Mesaj.*azi, / }),
    ).toBeVisible();
    expect(within(region).getByRole('button', { name: /AC.*Cere altă dată/ })).toBeVisible();
    expect(screen.queryByText(/Text foarte privat/)).toBeNull();
  });

  it('deschide răspunsul din memorie și îl scoate de pe ecran cu „Am citit”', async () => {
    const user = userEvent.setup();
    // The server never answers: what the device already opened must be enough.
    vi.spyOn(owner, 'getPortal').mockReturnValue(new Promise(() => {}));
    receive(info(maria, 'm', reply({ note: 'Ajung cu zece minute mai târziu' })));
    mount(names);
    await user.click(screen.getByRole('button', { name: /Maria Exemplu/ }));
    const sheet = screen.getByRole('dialog', { name: 'Maria Exemplu' });
    expect(within(sheet).getByText('Ajung cu zece minute mai târziu')).toBeVisible();
    expect(within(sheet).queryByText('Se verifică portalul…')).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Copiază linkul' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Retrage accesul' })).toBeNull();
    expect(within(sheet).queryByText('Mesajul terapeutului')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Am citit' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: /Răspunsuri/ })).toBeNull();
    expect(selectClient(useEntities.getState(), maria)?.data.seenReply).toBe('m'.repeat(16));
    await user.click(screen.getByRole('button', { name: 'Anulează' }));
    expect(screen.getByRole('button', { name: /Maria Exemplu/ })).toBeVisible();
  });

  it('trece confirmarea în calendar și închide singur un răspuns fără altceva de citit', async () => {
    const user = userEvent.setup();
    const { visit, status } = await booked();
    const answer = info(maria, 'm', reply({ answers: [{ key: visit.key, status: 'confirmed' }] }), [
      visit,
    ]);
    vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
    receive(answer);
    mount(names);
    await user.click(screen.getByRole('button', { name: /Confirmă programarea/ }));
    await user.click(await screen.findByRole('button', { name: 'Confirmă în calendar' }));
    await waitFor(() => expect(status()).toBe('confirmata'));
    await waitFor(() =>
      expect(selectClient(useEntities.getState(), maria)?.data.seenReply).toBe('m'.repeat(16)),
    );
    expect(await screen.findByText(/^Calendar actualizat/)).toBeVisible();
    // The sheet stays, so the change can still be published in the portal.
    const sheet = screen.getByRole('dialog', { name: 'Maria Exemplu' });
    expect(within(sheet).queryByRole('button', { name: 'Am citit' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Gata' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: /Răspunsuri/ })).toBeNull();
  });

  it('păstrează pe ecran un răspuns din care a rămas ceva de citit sau de hotărât', async () => {
    const user = userEvent.setup();
    const { visit, status } = await booked();
    const answer = info(
      maria,
      'm',
      reply({ note: 'Am și o întrebare', answers: [{ key: visit.key, status: 'cancel' }] }),
      [visit],
    );
    vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
    receive(answer);
    mount(names);
    await user.click(screen.getByRole('button', { name: /Cere anularea programării · mesaj/ }));
    await user.click(await screen.findByRole('button', { name: 'Anulează în calendar' }));
    expect(status()).toBe('programata');
    await user.click(screen.getByRole('button', { name: 'Confirmă anularea' }));
    await waitFor(() => expect(status()).toBe('anulata'));
    expect(await screen.findByText(/^Calendar actualizat/)).toBeVisible();
    expect(selectClient(useEntities.getState(), maria)?.data.seenReply).toBeUndefined();
    expect(await screen.findByRole('button', { name: 'Am citit' })).toBeVisible();
  });

  it('trece de la răspuns la tot portalul sau la dosar', async () => {
    const user = userEvent.setup();
    const answer = info(maria, 'm', reply({ note: 'Bună ziua' }));
    vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
    receive(answer);
    mount(names);
    await user.click(screen.getByRole('button', { name: /Maria Exemplu/ }));
    await user.click(screen.getByRole('button', { name: 'Tot portalul' }));
    expect(await screen.findByRole('button', { name: 'Copiază linkul' })).toBeVisible();
    expect(screen.getByText('Bună ziua')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Închide' }));
    await user.click(screen.getByRole('button', { name: /Maria Exemplu/ }));
    await user.click(screen.getByRole('link', { name: 'Vezi dosarul' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/biblioteca/' + maria);
  });

  it('se rezolvă și din dosar, iar accesul retras dispare imediat', async () => {
    const user = userEvent.setup();
    const answer = info(maria, 'm', reply({ note: 'Bună ziua' }));
    vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
    vi.spyOn(owner, 'revokePortal').mockResolvedValue(null);
    function Dossier() {
      const client = useEntities((s) => selectClient(s, maria));
      return client ? <PortalManager client={client} /> : null;
    }
    render(
      <MemoryRouter>
        <Dossier />
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('button', { name: 'Am citit' }));
    expect(selectClient(useEntities.getState(), maria)?.data.seenReply).toBe('m'.repeat(16));
    expect(screen.getByText('Bună ziua')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Am citit' })).toBeNull();
    // Reading the portal here also brings the first screen up to date.
    expect(useInbox.getState().items).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Retrage accesul' }));
    await user.click(screen.getByRole('button', { name: 'Confirmă retragerea' }));
    await waitFor(() => expect(useInbox.getState().items).toEqual([]));
  });

  describe('cu o cerere de programare', () => {
    const day = (ahead: number) => addDaysIso(calendarNow().day, ahead);
    const asks = (request: { date: string; time: string }, rest: Partial<PatientReply> = {}) => {
      const answer = info(maria, 'm', reply({ request, ...rest }));
      const page = answer.access?.session.page;
      if (page) page.times = { duration: 50, slots: [request] };
      vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
      return answer;
    };
    const visits = () =>
      selectAppointments(useEntities.getState()).map(({ data }) => [
        data.clientId === maria ? 'MP' : 'AC',
        data.date,
        data.startTime,
        data.durationMin,
        data.status,
      ]);
    async function openReply() {
      const user = userEvent.setup();
      mount(names);
      const row = screen.getByRole('button', { name: /Maria Exemplu/ });
      expect(row).toHaveTextContent(/cere o programare/i);
      await user.click(row);
      return user;
    }

    it('nu programează nimic singură; terapeutul o adaugă, iar răspunsul se închide', async () => {
      receive(asks({ date: day(3), time: '12:00' }));
      const user = await openReply();
      expect(visits()).toEqual([]);
      await user.click(screen.getByRole('button', { name: 'Adaugă în calendar' }));
      expect(await screen.findByText('În calendar')).toBeVisible();
      expect(visits()).toEqual([['MP', day(3), '12:00', 50, 'confirmata']]);
      expect(screen.queryByRole('button', { name: 'Adaugă în calendar' })).toBeNull();
      await waitFor(() =>
        expect(selectClient(useEntities.getState(), maria)?.data.seenReply).toBe('m'.repeat(16)),
      );
    });

    it('nu dă aceeași oră la doi pacienți', async () => {
      const slot = { date: day(3), time: '12:00' };
      receive(asks(slot));
      const user = await openReply();
      act(() => {
        createAppointmentRecord({
          clientId: andrei,
          date: slot.date,
          startTime: '12:30',
          durationMin: 50,
        });
      });
      await user.click(screen.getByRole('button', { name: 'Adaugă în calendar' }));
      expect(await screen.findByText(/Ora cerută nu mai este liberă/)).toBeVisible();
      expect(visits()).toEqual([['AC', slot.date, '12:30', 50, 'programata']]);
    });

    it('mută ședința pentru care pacientul cere altă dată', async () => {
      const { visit } = await booked();
      const answer = asks(
        { date: day(1), time: '10:30' },
        { answers: [{ key: visit.key, status: 'reschedule' }] },
      );
      answer.access?.session.page.visits.push(visit);
      receive(answer);
      const user = await openReply();
      expect(
        await screen.findByRole('button', { name: 'Adaugă o ședință separată' }),
      ).toBeVisible();
      // The visit itself is not in the way of its own new time.
      await user.click(await screen.findByRole('button', { name: /^Mută aici ședința din/ }));
      expect(await screen.findByText('În calendar')).toBeVisible();
      expect(visits()).toEqual([['MP', day(1), '10:30', 50, 'confirmata']]);
    });

    it('nu mută ședința în afara programului sau peste pauză', async () => {
      const { visit } = await booked();
      const hours = { start: '09:00', end: '17:00' };
      const slot = { date: day(1), time: '17:30' };
      const answer = asks(slot, { answers: [{ key: visit.key, status: 'reschedule' }] });
      answer.access?.session.page.visits.push(visit);
      receive(answer);
      const user = await openReply();
      act(() =>
        useEntities.getState().put('profile', PROFILE_ID, {
          calendar: { days: Array.from({ length: 7 }, () => hours), bufferMin: 15 },
        }),
      );
      const move = await screen.findByRole('button', { name: /^Mută aici ședința din/ });
      await user.click(move);
      expect(await screen.findByText(/Ora cerută nu mai este liberă/)).toBeVisible();
      // Inside the hours, but only ten minutes after another visit.
      slot.time = '14:00';
      act(() => {
        createAppointmentRecord({
          clientId: andrei,
          date: slot.date,
          startTime: '13:00',
          durationMin: 50,
        });
      });
      await user.click(move);
      await waitFor(() => expect(move).toBeEnabled());
      expect(visits().map(([, , time]) => time)).toEqual(['10:00', '13:00']);
    });

    it('așteaptă sincronizarea calendarului conectat', async () => {
      receive(asks({ date: day(3), time: '12:00' }));
      const { google } = useBridge.getState();
      useBridge.setState({ google: { ...google, connected: true } });
      try {
        const user = await openReply();
        await user.click(screen.getByRole('button', { name: 'Adaugă în calendar' }));
        expect(await screen.findByText(/Calendarul conectat nu a fost verificat/)).toBeVisible();
        expect(visits()).toEqual([]);
      } finally {
        act(() => useBridge.setState({ google }));
      }
    });

    it('nu mai oferă o oră trecută', async () => {
      receive(asks({ date: day(-1), time: '12:00' }));
      await openReply();
      expect(screen.getByText('Ora cerută a trecut.')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Adaugă în calendar' })).toBeNull();
    });
  });

  describe('cu chestionare', () => {
    const at = '2026-12-21T22:30:00.000Z';
    const phq9: FilledScale = {
      scale: 'phq9',
      answers: [2, 2, 1, 2, 1, 1, 1, 0, 1],
      difficulty: 2,
      at,
    };
    const gad7: FilledScale = {
      scale: 'gad7',
      answers: [0, 1, 2, 3, 0, 1, 2],
      difficulty: null,
      at,
    };
    const results = () =>
      selectScalesForClient(useEntities.getState(), maria).map(({ data }) => [
        data.scale,
        data.score,
      ]);
    const seen = () => selectClient(useEntities.getState(), maria)?.data.seenReply;

    it('semnalează riscul, arată scorul și răspunsurile și așteaptă decizia terapeutului', async () => {
      const user = userEvent.setup();
      const answer = info(maria, 'm', reply({ scales: [phq9, gad7] }));
      vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
      receive(answer);
      mount(names);
      const row = screen.getByRole('button', { name: /Maria Exemplu/ });
      expect(row).toHaveTextContent('Semnal de risc la întrebarea 9 din PHQ-9');
      expect(row).toHaveTextContent('PHQ-9 și GAD-7 completate');
      await user.click(row);
      const sheet = screen.getByRole('dialog', { name: 'Maria Exemplu' });
      const first = within(sheet).getByRole('group', { name: 'PHQ-9' });
      expect(first).toHaveTextContent('11 / 27');
      expect(first).toHaveTextContent('Moderată');
      expect(within(first).getByRole('alert')).toHaveTextContent('Câteva zile');
      const second = within(sheet).getByRole('group', { name: 'GAD-7' });
      expect(second).toHaveTextContent('9 / 21');
      expect(within(second).queryByRole('alert')).toBeNull();
      await user.click(within(first).getByText('Răspunsurile pacientului'));
      expect(
        within(first).getByText('Senzația de oboseală sau lipsă de energie').closest('li'),
      ).toHaveTextContent('Peste jumătate din zile');
      expect(results()).toEqual([]);
      await user.click(within(first).getByRole('button', { name: 'Adaugă în dosar' }));
      expect(await within(first).findByText('În dosar, cu data 22.12.2026')).toBeVisible();
      await user.click(within(second).getByRole('button', { name: 'Adaugă în dosar' }));
      expect(await within(second).findByText('În dosar, cu data 22.12.2026')).toBeVisible();
      expect(results()).toEqual(
        expect.arrayContaining([
          ['phq9', 11],
          ['gad7', 9],
        ]),
      );
      // A risk signal leaves the first screen only when the therapist says it was read.
      expect(seen()).toBeUndefined();
      await user.click(within(sheet).getByRole('button', { name: 'Am citit' }));
      expect(seen()).toBe('m'.repeat(16));
    });

    it('citește scalele CORE așa cum au fost tipărite, cu semnalul lor de risc', async () => {
      const user = userEvent.setup();
      const core10: FilledScale = {
        scale: 'core10',
        answers: [0, 4, 1, 0, 0, 2, 0, 0, 0, 0],
        difficulty: null,
        at,
      };
      const ypcore: FilledScale = {
        scale: 'ypcore',
        answers: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
        difficulty: null,
        at,
      };
      const answer = info(maria, 'm', reply({ scales: [core10, ypcore] }));
      vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
      receive(answer);
      mount(names);
      const row = screen.getByRole('button', { name: /Maria Exemplu/ });
      expect(row).toHaveTextContent(
        'Semnal de risc la întrebarea 6 din CORE-10 și întrebarea 4 din YP-CORE',
      );
      await user.click(row);
      const sheet = screen.getByRole('dialog', { name: 'Maria Exemplu' });
      const result = within(sheet).getByRole('group', { name: 'CORE-10' });
      expect(result).toHaveTextContent('7 / 40');
      expect(within(result).getByRole('alert')).toHaveTextContent('capăt zilelor: câteodată');
      await user.click(within(result).getByText('Răspunsurile pacientului'));
      const said = (text: string) => within(result).getByText(text).closest('li');
      expect(said('Am simțit că am cui să cer sprijin la nevoie')).toHaveTextContent(/deloc$/);
      expect(
        said('M-am simțit în stare să fac față când lucrurile mergeau prost'),
      ).toHaveTextContent(/des$/);
    });

    it('închide singur răspunsul când nu mai este nimic de citit sau de hotărât', async () => {
      const user = userEvent.setup();
      receive(info(maria, 'm', reply({ scales: [gad7] })));
      mount(names);
      await user.click(screen.getByRole('button', { name: /GAD-7 completat/ }));
      await user.click(screen.getByRole('button', { name: 'Adaugă în dosar' }));
      await waitFor(() => expect(seen()).toBe('m'.repeat(16)));
      expect(results()).toEqual([['gad7', 9]]);
      expect(screen.getByRole('button', { name: 'Gata' })).toBeVisible();
    });

    it('nu scoate de pe ecran programarea confirmată cât timp chestionarul nu este în dosar', async () => {
      const user = userEvent.setup();
      const { visit, status } = await booked();
      const answer = info(
        maria,
        'm',
        reply({ answers: [{ key: visit.key, status: 'confirmed' }], scales: [gad7] }),
        [visit],
      );
      vi.spyOn(owner, 'getPortal').mockResolvedValue(answer);
      receive(answer);
      mount(names);
      await user.click(screen.getByRole('button', { name: /GAD-7 completat/ }));
      await user.click(await screen.findByRole('button', { name: 'Confirmă în calendar' }));
      await waitFor(() => expect(status()).toBe('confirmata'));
      expect(await screen.findByText(/^Calendar actualizat/)).toBeVisible();
      expect(seen()).toBeUndefined();
      await user.click(screen.getByRole('button', { name: 'Adaugă în dosar' }));
      await waitFor(() => expect(seen()).toBe('m'.repeat(16)));
    });
  });

  it('se închide odată cu dosarul șters de pe alt dispozitiv', async () => {
    const user = userEvent.setup();
    receive(info(maria, 'm', reply({ note: 'Bună ziua' })));
    mount(names);
    await user.click(screen.getByRole('button', { name: /Maria Exemplu/ }));
    act(() => useEntities.getState().remove('client', maria));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Bună ziua')).toBeNull();
  });
});
