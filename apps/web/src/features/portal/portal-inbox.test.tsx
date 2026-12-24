import 'fake-indexeddb/auto';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { api, ApiError, NetworkError } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectClient, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { useSyncStatus } from '../../sync/status';
import { clearToasts, ToastRegion } from '../../ui';
import {
  checkInbox,
  describeReply,
  hasRisk,
  putAway,
  replyOf,
  startInbox,
  useInbox,
  useWaitingReplies,
} from './inbox';
import type { PatientReply, PublishedPage } from './model';
import * as owner from './owner';

const expiresAt = '2097-01-04T00:00:00.000Z';
const key = (letter: string) => letter.repeat(43);
const iv = (letter: string) => letter.repeat(16);
const page: PublishedPage = {
  visits: [
    { key: key('b'), date: '2097-01-05', time: '10:00', duration: 50, confirmed: false },
    { key: key('c'), date: '2097-01-12', time: '10:00', duration: 50, confirmed: false },
  ],
  worksheet: null,
  message: '',
  publishedAt: '2026-01-02T00:00:00.000Z',
};
const reply = (patch: Partial<PatientReply> = {}): PatientReply => ({
  answers: [],
  note: 'Mulțumesc',
  work: '',
  sentAt: '2026-01-02T10:00:00.000Z',
  publishedAt: page.publishedAt,
  ...patch,
});
/** What the therapist's device decrypts for one dossier. */
function portal(recordId: string, mark: string, patch: Partial<PatientReply> = {}) {
  const env = { v: 1 as const, iv: iv('z'), ct: 'B'.repeat(43) };
  const info: owner.OwnerInfo = {
    wire: {
      recordId,
      locator: key('a'),
      wrap: env,
      page: env,
      reply: { ...env, iv: iv(mark) },
      revision: 2,
      expiresAt,
    },
    access: {
      invalidReply: false,
      invite: { code: '01234567', secret: key('s') },
      session: { page, reply: reply(patch), revision: 2, expiresAt },
    },
  };
  return info;
}
const listed = (...rows: [recordId: string, mark: string][]) => ({
  replies: rows.map(([recordId, mark]) => ({ recordId, iv: iv(mark), expiresAt })),
});
function dossier(code: string, number: number) {
  return useEntities.getState().create('client', uuid7(), {
    ...CLIENT_DEFAULTS,
    code,
    number,
    numberProvisional: false,
    startDate: '2026-01-01',
  }).id;
}
const shown = () => useInbox.getState().items.map((item) => [item.recordId, item.iv]);
const opened = (index: number) => {
  const item = useInbox.getState().items[index];
  return item && replyOf(item);
};

describe('răspunsurile pacienților, pe dispozitivul terapeutului', () => {
  let maria: string, andrei: string;
  beforeEach(async () => {
    await vault.unlock({
      userId: 'inbox-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    maria = dossier('MP', 1);
    andrei = dossier('AC', 2);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearToasts();
    useSyncStatus.setState(useSyncStatus.getInitialState(), true);
    await vault.lock();
    await wipeLocal();
  });

  it('deschide fiecare răspuns o singură dată și uită totul la blocare', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(listed([maria, 'm'], [andrei, 'n']));
    const read = vi
      .spyOn(owner, 'getPortal')
      .mockImplementation(async (id) => portal(id, id === maria ? 'm' : 'n'));
    await checkInbox();
    expect(get.mock.calls[0]?.[0]).toBe('/portal/replies');
    expect(get.mock.calls[0]?.[2]).toEqual({ 'X-Terafolio-User': 'inbox-test' });
    expect(shown()).toEqual([
      [maria, iv('m')],
      [andrei, iv('n')],
    ]);
    expect(opened(0)?.note).toBe('Mulțumesc');
    await checkInbox();
    expect(read).toHaveBeenCalledTimes(2);
    // A newer reply replaces only its own dossier's entry.
    get.mockResolvedValue(listed([maria, 'q'], [andrei, 'n']));
    read.mockImplementation(async (id) => portal(id, 'q', { note: 'Altceva' }));
    await checkInbox();
    expect(read).toHaveBeenCalledTimes(3);
    expect(shown()).toContainEqual([maria, iv('q')]);
    expect(shown()).not.toContainEqual([maria, iv('m')]);
    await vault.lock();
    expect(useInbox.getState().items).toEqual([]);
  });

  it('nu citește ce a fost pus deoparte, un dosar necunoscut sau un acces retras între timp', async () => {
    useEntities.getState().put('client', maria, { seenReply: iv('m') });
    vi.spyOn(api, 'get').mockResolvedValue(listed([maria, 'm'], [uuid7(), 'x'], [andrei, 'n']));
    const read = vi.spyOn(owner, 'getPortal').mockResolvedValue(null);
    await checkInbox();
    expect(read.mock.calls.map(([id]) => id)).toEqual([andrei]);
    expect(shown()).toEqual([]);
  });

  it('semnalează un răspuns care nu poate fi deschis, fără să le oprească pe celelalte', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(listed([maria, 'm'], [andrei, 'n']));
    vi.spyOn(owner, 'getPortal').mockImplementation(async (id) => {
      const info = portal(id, id === maria ? 'm' : 'n');
      return id === maria ? { wire: info.wire } : info;
    });
    await checkInbox();
    const [first] = useInbox.getState().items;
    expect(first && describeReply(first)).toBe('Răspunsul nu a putut fi deschis');
    expect(opened(1)?.note).toBe('Mulțumesc');
  });

  it('păstrează ce era pe ecran când verificarea nu reușește', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValueOnce(listed([maria, 'm']));
    const read = vi.spyOn(owner, 'getPortal').mockResolvedValue(portal(maria, 'm'));
    await checkInbox();
    get.mockRejectedValueOnce(new NetworkError());
    await checkInbox();
    expect(shown()).toEqual([[maria, iv('m')]]);
    get.mockResolvedValue(listed([maria, 'm'], [andrei, 'n']));
    read.mockRejectedValueOnce(new ApiError(429, 'rate_limited'));
    await checkInbox();
    // Who replied is already known, so the row waits for the next check to be opened.
    expect(shown()).toEqual([
      [maria, iv('m')],
      [andrei, iv('n')],
    ]);
    expect(opened(1)).toBeUndefined();
    read.mockResolvedValue(portal(andrei, 'n'));
    await checkInbox();
    expect(opened(1)).toBeDefined();
  });

  it('nu mai scrie nimic dacă seiful se blochează în timpul citirii', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(listed([maria, 'm']));
    const answer = Promise.withResolvers<owner.OwnerInfo | null>();
    vi.spyOn(owner, 'getPortal').mockReturnValue(answer.promise);
    const check = checkInbox();
    await vi.waitFor(() => expect(owner.getPortal).toHaveBeenCalled());
    await vault.lock();
    answer.resolve(portal(maria, 'm'));
    await check;
    expect(useInbox.getState().items).toEqual([]);
  });

  it('verifică după fiecare sincronizare reușită, dar cel mult o dată la 15 secunde', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockResolvedValue(listed());
    const stop = startInbox();
    expect(get).not.toHaveBeenCalled();
    const synced = async (at: number) => {
      useSyncStatus.setState({ state: 'syncing' });
      useSyncStatus.setState({ state: 'idle', lastSyncAt: at });
      await vi.advanceTimersByTimeAsync(0);
    };
    await synced(1);
    expect(get).toHaveBeenCalledTimes(1);
    await synced(2);
    await synced(3);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(get).toHaveBeenCalledTimes(2);
    useSyncStatus.setState({ state: 'syncing' });
    useSyncStatus.setState({ state: 'offline' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).toHaveBeenCalledTimes(2);
    stop();
    await synced(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('pune deoparte un răspuns pe toate dispozitivele și îl aduce înapoi la „Anulează”', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(listed([maria, 'm'], [andrei, 'n']));
    vi.spyOn(owner, 'getPortal').mockImplementation(async (id) =>
      portal(id, id === maria ? 'm' : 'n', {
        sentAt: id === maria ? '2026-01-02T10:00:00.000Z' : '2026-01-03T10:00:00.000Z',
      }),
    );
    function Waiting() {
      return (
        <output>
          {useWaitingReplies()
            .map((item) => item.recordId)
            .join(' ')}
        </output>
      );
    }
    render(
      <>
        <Waiting />
        <ToastRegion />
      </>,
    );
    await act(async () => checkInbox());
    // The latest reply comes first.
    expect(screen.getByText(andrei + ' ' + maria)).toBeVisible();
    act(() => putAway(andrei, iv('n')));
    expect(screen.getByText(maria)).toBeVisible();
    expect(selectClient(useEntities.getState(), andrei)?.data.seenReply).toBe(iv('n'));
    act(() => screen.getByRole('button', { name: 'Anulează' }).click());
    expect(screen.getByText(andrei + ' ' + maria)).toBeVisible();
    // Another device put it away.
    act(() => useEntities.getState().put('client', maria, { seenReply: iv('m') }));
    expect(screen.getByText(andrei)).toBeVisible();
    act(() => useEntities.getState().remove('client', andrei));
    expect(screen.queryByText(andrei)).toBeNull();
  });

  it('rezumă răspunsul fără să arate textul scris de pacient', () => {
    const row = { recordId: maria, iv: iv('m'), expiresAt };
    const say = (patch: Partial<PatientReply>) =>
      describeReply({ ...row, info: portal(maria, 'm', patch) });
    expect(say({})).toBe('Mesaj');
    expect(say({ note: '', answers: [{ key: key('b'), status: 'confirmed' }] })).toBe(
      'Confirmă programarea',
    );
    expect(
      say({
        answers: [
          { key: key('b'), status: 'reschedule' },
          { key: key('c'), status: 'reschedule' },
        ],
        work: 'Text privat',
      }),
    ).toBe('Cere altă dată pentru 2 programări · fișă completată · mesaj');
    expect(
      say({
        note: '',
        answers: [
          { key: key('b'), status: 'confirmed' },
          { key: key('c'), status: 'cancel' },
        ],
      }),
    ).toBe('Cere anularea programării · confirmă programarea');
    expect(describeReply(row)).toBe('Răspuns nou');
    const at = '2026-01-02T10:00:00.000Z';
    const gad7 = { scale: 'gad7' as const, answers: Array(7).fill(1), difficulty: null, at };
    const phq9 = { scale: 'phq9' as const, answers: Array(9).fill(1), difficulty: null, at };
    expect(say({ note: '', scales: [gad7] })).toBe('GAD-7 completat');
    expect(say({ scales: [phq9, gad7] })).toBe('PHQ-9 și GAD-7 completate · mesaj');
    const who5 = { scale: 'who5' as const, answers: Array(5).fill(1), difficulty: null, at };
    expect(say({ note: '', scales: [phq9, gad7, who5] })).toBe('PHQ-9, GAD-7 și WHO-5 completate');
  });

  it('pune primul un răspuns pozitiv la întrebarea 9, oricât de vechi ar fi', async () => {
    const at = '2026-01-02T10:00:00.000Z';
    const phq9 = (last: number) => ({
      scale: 'phq9' as const,
      answers: [0, 0, 0, 0, 0, 0, 0, 0, last],
      difficulty: null,
      at,
    });
    const recent = portal(andrei, 'n', {
      sentAt: '2026-01-05T10:00:00.000Z',
      scales: [phq9(0)],
    });
    const risky = portal(maria, 'm', { sentAt: '2026-01-02T10:00:00.000Z', scales: [phq9(1)] });
    const row = (info: owner.OwnerInfo) => ({
      recordId: info.wire.recordId,
      iv: info.wire.reply?.iv ?? '',
      expiresAt,
      info,
    });
    useInbox.setState({ items: [row(recent), row(risky)] });
    expect(hasRisk(row(risky))).toBe(true);
    expect(hasRisk(row(recent))).toBe(false);
    function List() {
      return useWaitingReplies().map((item) => <p key={item.iv}>{item.recordId}</p>);
    }
    const { container } = render(<List />);
    expect(Array.from(container.children, (p) => p.textContent)).toEqual([maria, andrei]);
  });
});
