import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDaysIso, CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { selectScalesForClient } from '../../local/entities';
import { api, ApiError } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectClient, useEntities } from '../../local/entities';
import { createAppointmentRecord } from '../../local/appointments';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { calendarNow } from '../calendar/availability';
import { useBridge } from '../calendar/bridge/service';
import { calendarUnchecked } from '../calendar/free-days';
import type { FilledScale, PortalScale, PublishedPage } from './model';
import * as owner from './owner';
import { PortalManager } from './PortalManager';

const id = uuid7();
function Manager() {
  const client = useEntities((s) => selectClient(s, id));
  if (!client) throw Error('missing');
  return (
    <MemoryRouter>
      <PortalManager client={client} />
    </MemoryRouter>
  );
}
const invitation = (expiresAt: string): owner.OwnerInfo => {
  const env = { v: 1 as const, iv: 'A'.repeat(16), ct: 'B'.repeat(43) };
  return {
    wire: {
      locator: 'a'.repeat(43),
      recordId: id,
      wrap: env,
      page: env,
      reply: null,
      revision: 1,
      expiresAt,
    },
    access: {
      invalidReply: false,
      invite: { code: '01234567', secret: 'b'.repeat(43) },
      session: {
        reply: null,
        revision: 1,
        expiresAt,
        page: {
          publishedAt: new Date().toISOString(),
          visits: [],
          message: 'Mesaj sintetic',
          worksheet: null,
        },
      },
    },
  };
};
/** The same invitation, with questionnaires asked and maybe already answered. */
function withScales(asked: PortalScale[], answered: FilledScale[]) {
  const info = invitation('2097-01-01T00:00:00.000Z');
  const session = info.access?.session;
  if (!session) throw Error('missing');
  session.page.scales = asked;
  if (answered.length) {
    info.wire.reply = { v: 1, iv: 'R'.repeat(16), ct: 'B'.repeat(43) };
    session.reply = {
      answers: [],
      note: '',
      work: '',
      sentAt: '2026-12-22T08:00:00.000Z',
      publishedAt: session.page.publishedAt,
      scales: answered,
    };
  }
  return info;
}
describe('gestionarea portalului pacientului', () => {
  beforeEach(async () => {
    await vault.unlock({
      userId: 'portal-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useEntities.getState().create('client', id, {
      ...CLIENT_DEFAULTS,
      code: 'AC',
      number: 1,
      numberProvisional: false,
      startDate: '2026-03-16',
      worksheetTitle: 'Jurnal',
      worksheet: 'Prima fișă',
    });
  });
  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await vault.lock();
    await wipeLocal();
  });

  it('cere reselecția atunci când sincronizarea schimbă fișa fără să îi schimbe titlul', async () => {
    vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
    const publish = vi.spyOn(owner, 'publishPage').mockResolvedValue(null);
    render(<Manager />);
    const checkbox = await screen.findByRole('checkbox', { name: /Include fișa/ });
    const create = screen.getByRole('button', { name: 'Creează invitația' });
    fireEvent.click(checkbox);
    expect(create).toBeEnabled();
    act(() => useEntities.getState().put('client', id, { worksheet: 'Altă fișă' }));
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('Fișa s-a modificat');
    expect(create).toBeDisabled();
    fireEvent.click(create);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    expect(create).toBeEnabled();
    await act(async () => {
      fireEvent.click(create);
    });
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0]?.[2].worksheet).toEqual({ title: 'Jurnal', body: 'Altă fișă' });
  });

  it('ascunde invitația, codul și conținutul la expirare și afișează data din România', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-07T22:29:59.000Z'));
    vi.spyOn(owner, 'getPortal').mockResolvedValue(invitation('2026-03-07T22:30:00.000Z'));
    await act(async () => {
      render(<Manager />);
    });
    expect(screen.getByText(/^Acces până pe/)).toHaveTextContent(/8 .*00:30/);
    fireEvent.click(screen.getByRole('button', { name: 'Arată codul de acces' }));
    expect(screen.getByText('01234567')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Invitația a expirat');
    expect(screen.queryByText('01234567')).toBeNull();
    expect(screen.queryByText('Copiază linkul')).toBeNull();
    expect(screen.queryByText('Mesaj sintetic')).toBeNull();
  });

  it('semnalează revocarea sesiunii doar dacă răspunsul aparține seifului activ', async () => {
    const expire = vi.fn();
    window.addEventListener('tf-unauthorized', expire);
    try {
      const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(401, 'unauthorized'));
      let active = true;
      const old = owner.getPortal(id, () => active);
      active = false;
      await expect(old).rejects.toMatchObject({ status: 401 });
      expect(expire).not.toHaveBeenCalled();
      await expect(owner.getPortal(id, () => true)).rejects.toMatchObject({ status: 401 });
      expect(expire).toHaveBeenCalledOnce();
      expect(post.mock.calls[1]?.[3]).toEqual({ 'X-Terafolio-User': 'portal-test' });
    } finally {
      window.removeEventListener('tf-unauthorized', expire);
    }
  });

  it('publică doar chestionarele alese și spune ce se întâmplă la întrebarea 9', async () => {
    vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
    const publish = vi.spyOn(owner, 'publishPage').mockResolvedValue(null);
    render(<Manager />);
    const phq9 = await screen.findByRole('checkbox', { name: /PHQ-9/ });
    const create = screen.getByRole('button', { name: 'Creează invitația' });
    fireEvent.click(screen.getByRole('checkbox', { name: /GAD-7/ }));
    expect(create).toBeEnabled();
    expect(screen.queryByText(/Nu primești o alertă/)).toBeNull();
    fireEvent.click(phq9);
    expect(screen.getByText(/Nu primești o alertă/)).toHaveTextContent('PHQ-9 întreabă');
    await act(async () => {
      fireEvent.click(create);
    });
    expect(publish.mock.calls[0]?.[2].scales).toEqual(['phq9', 'gad7']);
    publish.mockClear();
    // Nothing is published now, so the form starts over with nothing asked.
    expect(screen.getByRole('checkbox', { name: /PHQ-9/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /GAD-7/ })).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('Mesaj pentru pacient'), { target: { value: 'Bună' } });
    await act(async () => {
      fireEvent.click(create);
    });
    expect(publish.mock.calls[0]?.[2]).not.toHaveProperty('scales');
  });

  it('oferă toate scalele, cu un indiciu despre când se potrivesc', async () => {
    vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
    const publish = vi.spyOn(owner, 'publishPage').mockResolvedValue(null);
    render(<Manager />);
    const scale = (name: RegExp) => screen.getByRole('checkbox', { name });
    await screen.findByRole('checkbox', { name: /^PHQ-9/ });
    expect(scale(/^WHO-5/)).toHaveAccessibleName(/5 întrebări Orice caz/);
    fireEvent.click(scale(/^WHO-5/));
    expect(screen.queryByText(/Nu primești o alertă/)).toBeNull();
    fireEvent.click(scale(/^YP-CORE/));
    expect(screen.getByText(/Pentru un minor/)).toBeVisible();
    fireEvent.click(scale(/^CORE-10/));
    expect(screen.getByText(/Nu primești o alertă/)).toHaveTextContent(
      'CORE-10 și YP-CORE întreabă',
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Creează invitația' }));
    });
    expect(publish.mock.calls[0]?.[2].scales).toEqual(['who5', 'core10', 'ypcore']);
  });

  it('nu cere din nou, din greșeală, un chestionar completat și nu lasă răspunsurile să se piardă', async () => {
    const filled: FilledScale = {
      scale: 'gad7',
      answers: [1, 1, 1, 1, 1, 1, 1],
      difficulty: null,
      at: '2026-12-22T08:00:00.000Z',
    };
    vi.spyOn(owner, 'getPortal').mockResolvedValue(withScales(['phq9', 'gad7'], [filled]));
    render(<Manager />);
    fireEvent.click(await screen.findByRole('button', { name: 'Actualizează conținutul' }));
    expect(screen.getByRole('checkbox', { name: /PHQ-9/ })).toBeChecked();
    const gad7 = screen.getByRole('checkbox', { name: /GAD-7/ });
    expect(gad7).not.toBeChecked();
    expect(gad7).toHaveAccessibleName(/completat pe 22.12.2026/);
    const warning = screen.getByText(/GAD-7 nu este încă în dosar/);
    expect(warning).toHaveTextContent('Următorul răspuns al pacientului îl înlocuiește.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adaugă în dosar' }));
    });
    await vi.waitFor(() =>
      expect(selectScalesForClient(useEntities.getState(), id)).toHaveLength(1),
    );
    expect(screen.queryByText(/nu este încă în dosar/)).toBeNull();
  });

  describe('orele propuse', () => {
    const ahead = (days: number) => addDaysIso(calendarNow().day, days);
    const offer = () => screen.getByRole('checkbox', { name: 'Pacientul poate cere o programare' });
    const book = (date: string, startTime: string) =>
      act(() => {
        createAppointmentRecord({ clientId: id, date, startTime, durationMin: 50 });
      });
    const from = (date: string) =>
      fireEvent.change(screen.getByLabelText('Începând cu'), { target: { value: date } });
    const hour = (name: string) => screen.getByRole('button', { name });

    it('vin din calendar, se aleg una câte una și se publică în ordine', async () => {
      vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
      const publish = vi.spyOn(owner, 'publishPage').mockResolvedValue(null);
      book(ahead(2), '10:00');
      render(<Manager />);
      await screen.findByRole('checkbox', { name: /^PHQ-9/ });
      const create = screen.getByRole('button', { name: 'Creează invitația' });
      fireEvent.click(offer());
      expect(create).toBeDisabled();
      expect(screen.getByText(/Alege cel puțin o oră liberă/)).toBeVisible();
      from(ahead(2));
      expect(screen.queryByRole('button', { name: '10:30' })).toBeNull();
      fireEvent.click(hour('14:00'));
      fireEvent.click(hour('09:00'));
      fireEvent.click(hour('16:00'));
      fireEvent.click(hour('16:00'));
      expect(
        within(screen.getByRole('list', { name: 'Ore propuse' })).getAllByRole('listitem'),
      ).toHaveLength(2);
      await act(async () => {
        fireEvent.click(create);
      });
      expect(publish.mock.calls[0]?.[2].times).toEqual({
        duration: 50,
        slots: [
          { date: ahead(2), time: '09:00' },
          { date: ahead(2), time: '14:00' },
        ],
      });
    });

    it('se opresc la ultima zi pe care portalul o mai poate arăta', async () => {
      vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
      render(<Manager />);
      await screen.findByRole('checkbox', { name: /^PHQ-9/ });
      fireEvent.click(offer());
      from(ahead(90));
      const week = within(screen.getByRole('group', { name: 'Următoarele 7 zile' }));
      expect(week.getAllByRole('button')).toHaveLength(1);
      expect(hour('09:00')).toBeEnabled();
      from(ahead(91));
      expect(screen.getByText('Alege o zi din următoarele 90 de zile.')).toBeVisible();
      expect(screen.queryByRole('button', { name: '09:00' })).toBeNull();
    });

    it('nu se aleg cât timp calendarul conectat nu este verificat', async () => {
      vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
      const { google } = useBridge.getState();
      useBridge.setState({ google: { ...google, connected: true } });
      try {
        render(<Manager />);
        await screen.findByRole('checkbox', { name: /^PHQ-9/ });
        fireEvent.click(offer());
        from(ahead(2));
        expect(screen.getByRole('alert')).toHaveTextContent('Calendarul conectat nu a fost');
        expect(hour('09:00')).toBeDisabled();
      } finally {
        act(() => useBridge.setState({ google }));
      }
    });

    it('se aleg doar din săptămânile pe care calendarul conectat le acoperă întregi', async () => {
      vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
      const { google } = useBridge.getState();
      const result = {
        links: [],
        suggestions: [],
        busy: [],
        pushed: 0,
        removed: 0,
        conflicts: 0,
        more: false,
      };
      useBridge.setState({
        google: { ...google, connected: true, result, syncedAt: Date.now() },
      });
      try {
        // Sixty days are read: the last one may still be used, the next one may not.
        expect(calendarUnchecked(ahead(60))).toBe(false);
        expect(calendarUnchecked(ahead(61))).toBe(true);
        render(<Manager />);
        await screen.findByRole('checkbox', { name: /^PHQ-9/ });
        fireEvent.click(offer());
        from(ahead(54));
        expect(screen.queryByRole('alert')).toBeNull();
        expect(hour('09:00')).toBeEnabled();
        from(ahead(55));
        expect(screen.getByRole('alert')).toHaveTextContent('următoarele 60 de zile');
        expect(hour('09:00')).toBeDisabled();
      } finally {
        act(() => useBridge.setState({ google }));
      }
    });

    it('alese mai demult, nu se publică până la o nouă verificare a calendarului', async () => {
      const times = { duration: 50, slots: [{ date: ahead(2), time: '14:00' }] };
      const publish = (data: Partial<PublishedPage>) =>
        owner.publishPage(
          id,
          null,
          {
            visits: [],
            worksheet: null,
            message: 'Bună',
            publishedAt: new Date().toISOString(),
            ...data,
          },
          7,
          () => true,
        );
      await saveQueue.flush();
      const send = vi.spyOn(api, 'post').mockResolvedValue({ portal: null });
      const { google } = useBridge.getState();
      useBridge.setState({ google: { ...google, connected: true } });
      try {
        await expect(publish({ times })).rejects.toThrow('unchecked');
        expect(send).not.toHaveBeenCalled();
        // The rest of the page does not depend on the calendar.
        await expect(publish({})).resolves.toBeNull();
      } finally {
        act(() => useBridge.setState({ google }));
      }
      await expect(publish({ times })).resolves.toBeNull();
    });

    it('nu se publică dacă s-au ocupat între timp', async () => {
      vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
      render(<Manager />);
      await screen.findByRole('checkbox', { name: /^PHQ-9/ });
      fireEvent.click(offer());
      from(ahead(2));
      fireEvent.click(hour('09:00'));
      fireEvent.click(hour('14:00'));
      const create = screen.getByRole('button', { name: 'Creează invitația' });
      expect(create).toBeEnabled();
      book(ahead(2), '14:30');
      expect(create).toBeDisabled();
      expect(screen.getByRole('alert')).toHaveTextContent('Unele ore propuse nu mai sunt libere');
      fireEvent.click(screen.getByRole('button', { name: 'Elimină selecțiile modificate' }));
      expect(create).toBeEnabled();
      expect(screen.getByText(/^1 din 12 ore/)).toBeVisible();
      const times = { duration: 50, slots: [{ date: ahead(2), time: '14:00' }] };
      await saveQueue.flush();
      await expect(
        owner.publishPage(
          id,
          null,
          {
            visits: [],
            worksheet: null,
            message: '',
            publishedAt: new Date().toISOString(),
            times,
          },
          7,
          () => true,
        ),
      ).rejects.toThrow('stale');
    });

    it('după ce cererea a fost acceptată, portalul propune ședința în locul orelor', async () => {
      const info = invitation('2097-01-01T00:00:00.000Z');
      const session = info.access?.session;
      if (!session) throw Error('missing');
      const slot = { date: ahead(2), time: '09:00' };
      session.page.times = { duration: 50, slots: [slot, { date: ahead(2), time: '14:00' }] };
      session.reply = {
        answers: [],
        note: '',
        work: '',
        sentAt: new Date().toISOString(),
        publishedAt: session.page.publishedAt,
        request: slot,
      };
      vi.spyOn(owner, 'getPortal').mockResolvedValue(info);
      render(<Manager />);
      expect(await screen.findByText(/^Ore propuse:/)).toHaveTextContent('09:00');
      await act(async () => {
        fireEvent.click(hour('Adaugă în calendar'));
      });
      expect(await screen.findByText('În calendar')).toBeVisible();
      await waitFor(() => expect(hour('Actualizează conținutul')).toBeEnabled());
      fireEvent.click(hour('Actualizează conținutul'));
      expect(offer()).not.toBeChecked();
      expect(screen.getByRole('checkbox', { name: /09:00/ })).toBeChecked();
    });
  });

  it('arată în conținutul publicat ce chestionare au fost cerute', async () => {
    vi.spyOn(owner, 'getPortal').mockResolvedValue(withScales(['phq9', 'gad7'], []));
    render(<Manager />);
    fireEvent.click(await screen.findByText(/^Conținut publicat/));
    expect(screen.getByText('Chestionare: PHQ-9, GAD-7')).toBeVisible();
  });
});
