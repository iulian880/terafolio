import { StrictMode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GAD7_ITEMS,
  PFIZER_SCALE_LICENSE,
  PHQ9_DIFFICULTY_QUESTION,
  PHQ9_INSTRUCTION,
  PHQ9_ITEMS,
  PHQ9_TITLE,
  SCALE_FORMS,
} from '@terafolio/shared';
import { openPatient, readInvite, type Access } from './access';
import { PatientReply, type FilledScale, type PatientSession, type PublishedPage } from './model';
import { PortalPage } from './PortalPage';

vi.mock('./access', () => ({ readInvite: vi.fn(), openPatient: vi.fn() }));
const secret = 'a'.repeat(43);
const key = 'b'.repeat(43);
const code = '01234567';
const page = {
  visits: [
    { key, date: '2097-01-05', time: '23:40', duration: 50, confirmed: false },
    { key: 'c'.repeat(43), date: '2001-01-01', time: '11:00', duration: 30, confirmed: false },
  ],
  publishedAt: '2026-01-02T00:00:00.123Z',
  message: 'Un mesaj de test.',
  worksheet: { title: 'Jurnal', body: 'Ce ai observat astăzi?' },
};
const reply: PatientReply = {
  note: 'Primul mesaj',
  work: 'Prima fișă',
  answers: [{ key, status: 'reschedule' }],
  publishedAt: page.publishedAt,
  sentAt: '2026-01-02T10:00:00.456Z',
};
function service(overrides: Partial<PatientSession> = {}): Access {
  const session: PatientSession = {
    page,
    reply: null,
    revision: 1,
    expiresAt: '2097-01-04T00:00:00.000Z',
    ...overrides,
  };
  const api: Access = {
    session,
    refresh: vi.fn(async () => api),
    send: vi.fn(async (next: PatientReply) =>
      service({ ...session, reply: PatientReply.parse(next), revision: session.revision + 1 }),
    ),
  };
  return api;
}
const button = (name: string) => screen.getByRole('button', { name });
const note = () => screen.getByLabelText('Mesaj pentru terapeut');
const work = () => screen.getByLabelText('Răspuns la fișă');
const codeInput = () => screen.getByLabelText('Cod de acces');
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
async function submit(input: HTMLElement) {
  const form = input.closest('form');
  if (!form) throw Error('Formular absent');
  await act(async () => {
    fireEvent.submit(form);
  });
}
async function open(api: Access) {
  vi.mocked(openPatient).mockResolvedValue(api);
  render(
    <StrictMode>
      <PortalPage />
    </StrictMode>,
  );
  change(codeInput(), code);
  await submit(codeInput());
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readInvite).mockReturnValue(secret);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Portalul invitatului', () => {
  it('nu face cereri pentru un link incomplet', () => {
    vi.mocked(readInvite).mockReturnValue(null);
    render(<PortalPage />);
    expect(screen.getByText('Ai nevoie de o invitație')).toBeVisible();
    expect(screen.queryByLabelText('Cod de acces')).toBeNull();
    expect(openPatient).not.toHaveBeenCalled();
  });

  it('spune cine poate citi răspunsurile înainte să ceară ceva, fără să închidă portalul', () => {
    render(<PortalPage />);
    expect(screen.getByText(/se criptează pe acest dispozitiv/)).toHaveTextContent(
      'terapeutul tău și cine are atât linkul, cât și codul',
    );
    const more = screen.getByRole('link', { name: /Cum sunt folosite datele tale/ });
    expect(more).toHaveAttribute('href', '/confidentialitate#pacienti');
    expect(more).toHaveAttribute('target', '_blank');
    expect(more).toHaveAttribute('rel', 'noopener');
  });

  it('citește invitația o singură dată în StrictMode, permite lipirea, golește codul la eșec și permite reîncercarea', async () => {
    const user = userEvent.setup();
    vi.mocked(openPatient).mockRejectedValueOnce(Error('denied')).mockResolvedValueOnce(service());
    render(
      <StrictMode>
        <PortalPage />
      </StrictMode>,
    );
    expect(readInvite).toHaveBeenCalledTimes(1);
    expect(codeInput()).toHaveAttribute('type', 'password');
    await user.click(codeInput());
    await user.paste('0123 4567');
    expect(openPatient).not.toHaveBeenCalled();
    await user.click(button('Deschide portalul'));
    expect(openPatient).toHaveBeenCalledWith(secret, code);
    expect(screen.getByRole('alert')).toHaveTextContent('Verifică linkul');
    expect(codeInput()).toHaveValue('');
    await user.type(codeInput(), code + '{Enter}');
    expect(await screen.findByText(page.message)).toBeVisible();
    expect(document.body.innerHTML).not.toContain(secret);
    expect(document.body.innerHTML).not.toContain(code);
  });

  it('afișează numai programările viitoare la ora României și trimite un singur răspuns explicit', async () => {
    const api = service();
    const user = userEvent.setup();
    await open(api);
    expect(screen.getByText('23:40–00:30 (+1 zi)')).toBeVisible();
    expect(screen.queryByText(/11:00/)).toBeNull();
    expect(button('Trimite răspunsul')).toBeDisabled();
    await user.click(button('Confirm'));
    expect(button('Confirm')).toHaveAttribute('aria-pressed', 'true');
    await user.click(button('Cer anularea'));
    expect(button('Confirm')).toHaveAttribute('aria-pressed', 'false');
    await user.type(note(), 'Mulțumesc!');
    await user.type(work(), 'Observație');
    expect(api.send).not.toHaveBeenCalled();
    await user.click(button('Trimite răspunsul'));
    expect(api.send).toHaveBeenCalledExactlyOnceWith({
      answers: [{ key, status: 'cancel' }],
      note: 'Mulțumesc!',
      work: 'Observație',
      sentAt: expect.any(String),
      publishedAt: page.publishedAt,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Răspuns trimis');
    expect(button('Actualizează răspunsul')).toBeDisabled();
  });

  it('păstrează fișa și mesajul trimise anterior când se modifică numai o opțiune', async () => {
    const api = service({ reply });
    await open(api);
    expect(note()).toHaveValue(reply.note);
    expect(work()).toHaveValue(reply.work);
    expect(button('Schimbă data')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('Confirm'));
    await submit(note());
    expect(api.send).toHaveBeenCalledExactlyOnceWith({
      ...reply,
      sentAt: expect.any(String),
      answers: [{ key, status: 'confirmed' }],
    });
  });

  it('nu reutilizează automat răspunsuri din altă versiune sau dintr-o fișă retrasă', async () => {
    const api = service({
      reply,
      page: { ...page, publishedAt: '2026-01-05T00:00:00.000Z', worksheet: null },
    });
    await open(api);
    expect(note()).toHaveValue('');
    expect(screen.queryByLabelText('Răspuns la fișă')).toBeNull();
    expect(button('Schimbă data')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByText(/Ultimul răspuns/));
    expect(screen.getByText(reply.work)).toBeVisible();
    expect(screen.getByText('Cerere de reprogramare')).toBeVisible();
    change(note(), 'Mesaj nou');
    await submit(note());
    expect(api.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        note: 'Mesaj nou',
        work: '',
        answers: [],
        publishedAt: api.session.page.publishedAt,
      }),
    );
  });

  it('nu trimite o versiune veche și păstrează separat textul încă netrimis la revizuire', async () => {
    const api = service();
    const latest = service({ revision: 2, reply });
    vi.mocked(api.refresh).mockResolvedValue(latest);
    await open(api);
    change(note(), 'Textul meu');
    await submit(note());
    expect(api.send).not.toHaveBeenCalled();
    expect(latest.send).not.toHaveBeenCalled();
    expect(note()).toHaveAttribute('readonly');
    expect(note()).toHaveValue('Textul meu');
    await userEvent.setup().click(button('Vezi versiunea nouă'));
    expect(note()).toHaveValue(reply.note);
    fireEvent.click(screen.getByText('Text netrimis din versiunea anterioară'));
    expect(screen.getByText('Textul meu')).toBeVisible();
    expect(latest.send).not.toHaveBeenCalled();
  });

  it('ține textul după eroare de rețea și nu retrimite automat după conflict', async () => {
    const api = service();
    vi.mocked(api.refresh).mockRejectedValueOnce(Error('network'));
    vi.mocked(api.send).mockRejectedValue(Error('stale'));
    await open(api);
    change(note(), 'Păstrează');
    await submit(note());
    expect(screen.getByText(/Verifică internetul/)).toBeVisible();
    expect(note()).toHaveValue('Păstrează');
    await userEvent.setup().click(button('Reîncearcă'));
    expect(api.send).not.toHaveBeenCalled();
    await submit(note());
    expect(screen.getByText('Portalul s-a actualizat')).toBeVisible();
    await submit(note());
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it('nu își reia sesiunea după închidere în timpul salvării', async () => {
    const api = service();
    let resolve!: (next: Access) => void;
    vi.mocked(api.send).mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    await open(api);
    change(note(), 'Nesalvat');
    await submit(note());
    await submit(note());
    expect(api.send).toHaveBeenCalledTimes(1);
    await userEvent.setup().click(button('Închide portalul'));
    await act(async () => {
      resolve(service({ reply }));
    });
    expect(screen.getByText('Portal închis')).toBeVisible();
    expect(screen.queryByText(page.message)).toBeNull();
    expect(screen.queryByLabelText('Cod de acces')).toBeNull();
    expect(document.body.innerHTML).not.toContain('Nesalvat');
  });

  it('maschează pagina în fundal și verifică revocarea la revenire', async () => {
    const api = service();
    vi.mocked(api.refresh).mockRejectedValue(Error('denied'));
    await open(api);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(page.message)).not.toBeVisible();
    expect(api.refresh).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    await act(async () => {
      fireEvent(document, new Event('visibilitychange'));
    });
    expect(screen.getByText('Acces încheiat')).toBeVisible();
    expect(screen.queryByText(page.message)).toBeNull();
  });

  it('ține conținutul ascuns la revenire până la o verificare reușită și recuperează ciorna', async () => {
    const api = service();
    let reject!: (error: Error) => void;
    vi.mocked(api.refresh).mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    await open(api);
    change(note(), 'Text local');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText('Se verifică accesul…')).toBeVisible();
    expect(screen.queryByText(page.message)).toBeNull();
    await act(async () => reject(Error('network')));
    expect(screen.queryByText(page.worksheet.body)).toBeNull();
    expect(document.body.innerHTML).not.toContain('Text local');
    await userEvent.setup().click(button('Reîncearcă'));
    expect(screen.getByText(page.message)).toBeVisible();
    expect(note()).toHaveValue('Text local');
    expect(api.send).not.toHaveBeenCalled();
  });

  it('nu dezvăluie date pe baza unei verificări începute înainte de ascunderea filei', async () => {
    const api = service();
    let resolve!: (value: Access) => void;
    vi.mocked(api.refresh)
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      )
      .mockRejectedValueOnce(Error('denied'));
    await open(api);
    change(note(), 'Netrimis');
    await submit(note());
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => resolve(api));
    expect(api.refresh).toHaveBeenCalledTimes(2);
    expect(api.send).not.toHaveBeenCalled();
    expect(screen.getByText('Acces încheiat')).toBeVisible();
    expect(screen.queryByText(page.message)).toBeNull();
  });

  it('ascunde imediat o fișă retrasă fără a pierde textul netrimis la revizuire', async () => {
    const api = service();
    const replacement = service({
      revision: 2,
      page: {
        ...page,
        visits: [],
        message: 'Mesaj nou',
        worksheet: null,
        publishedAt: '2026-01-03T00:00:00.001Z',
      },
    });
    vi.mocked(api.refresh).mockResolvedValue(replacement);
    await open(api);
    change(work(), 'Ciorna mea');
    await submit(note());
    expect(screen.queryByText(page.worksheet.body)).toBeNull();
    expect(screen.queryByText(page.message)).toBeNull();
    expect(screen.queryByText('23:40–00:30 (+1 zi)')).toBeNull();
    await userEvent.setup().click(button('Vezi versiunea nouă'));
    expect(screen.getByText('Mesaj nou')).toBeVisible();
    fireEvent.click(screen.getByText('Text netrimis din versiunea anterioară'));
    expect(screen.getByText('Ciorna mea')).toBeVisible();
    expect(api.send).not.toHaveBeenCalled();
  });

  it('înlocuiește invitația prin hashchange fără să păstreze date sau să reia o deschidere veche', async () => {
    const api = service();
    await open(api);
    change(note(), 'Nesalvat');
    const next = 'x'.repeat(43);
    vi.mocked(readInvite).mockReturnValue(next);
    fireEvent(window, new Event('hashchange'));
    expect(codeInput()).toHaveValue('');
    expect(document.body.innerHTML).not.toContain('Nesalvat');
    expect(screen.queryByText(page.message)).toBeNull();
    let resolve!: (access: Access) => void;
    vi.mocked(openPatient).mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    change(codeInput(), code);
    await submit(codeInput());
    expect(openPatient).toHaveBeenLastCalledWith(next, code);
    // Reopening even the same invitation must invalidate the old request.
    fireEvent(window, new Event('hashchange'));
    await act(async () => {
      resolve(api);
    });
    expect(codeInput()).toHaveValue('');
    expect(screen.queryByText(page.message)).toBeNull();
    change(codeInput(), code);
    await submit(codeInput());
    expect(note()).toHaveValue('');
    expect(readInvite).toHaveBeenCalledTimes(3);
  });

  it('blochează după cinci minute de inactivitate, șterge ciorna și cere din nou codul', async () => {
    vi.useFakeTimers();
    const api = service();
    await open(api);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000);
    });
    expect(api.refresh).toHaveBeenCalledTimes(2);
    change(note(), 'Mesaj privat');
    fireEvent.keyDown(note(), { key: 'a' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299_999);
    });
    expect(note()).toHaveValue('Mesaj privat');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByText('Portal blocat')).toBeVisible();
    expect(codeInput()).toHaveValue('');
    expect(document.body.innerHTML).not.toContain('Mesaj privat');
    change(codeInput(), code);
    await submit(codeInput());
    expect(note()).toHaveValue('');
    expect(openPatient).toHaveBeenCalledTimes(2);
    expect(readInvite).toHaveBeenCalledTimes(1);
  });

  it('blochează accesul exact la termen chiar dacă timpul de inactivitate nu a trecut', async () => {
    vi.useFakeTimers();
    await open(service({ expiresAt: new Date(Date.now() + 1234).toISOString() }));
    expect(screen.getByText(page.message)).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1234);
    });
    expect(screen.getByText('Acces încheiat')).toBeVisible();
    expect(screen.queryByLabelText('Cod de acces')).toBeNull();
  });

  describe('cu ore propuse', () => {
    const slots = [
      { date: '2096-01-03', time: '09:00' },
      { date: '2096-01-03', time: '14:00' },
      { date: '2096-01-04', time: '10:30' },
      { date: '2001-01-01', time: '10:00' },
    ];
    const offered: PublishedPage = { ...page, times: { duration: 50, slots } };

    it('lasă pacientul să ceară o singură oră, dintre cele viitoare', async () => {
      const api = service({ page: offered });
      await open(api);
      const section = screen.getByRole('heading', { name: 'Cere o programare' }).parentElement;
      expect(section).toHaveTextContent('abia după ce terapeutul o confirmă');
      expect(screen.queryByRole('button', { name: '10:00' })).toBeNull();
      fireEvent.click(button('09:00'));
      fireEvent.click(button('10:30'));
      expect(button('09:00')).toHaveAttribute('aria-pressed', 'false');
      expect(button('10:30')).toHaveAttribute('aria-pressed', 'true');
      await submit(note());
      expect(vi.mocked(api.send).mock.calls[0]?.[0].request).toEqual(slots[2]);
      expect(button('10:30')).toHaveAttribute('aria-pressed', 'true');
      expect(button('Actualizează răspunsul')).toBeDisabled();
    });

    it('renunță la o cerere trimisă și păstrează restul răspunsului', async () => {
      const api = service({ page: offered, reply: { ...reply, request: slots[1] } });
      await open(api);
      fireEvent.click(button('14:00'));
      await submit(note());
      const [sent] = vi.mocked(api.send).mock.calls[0] ?? [];
      expect(sent).not.toHaveProperty('request');
      expect(sent?.note).toBe(reply.note);
    });

    it('nu trimite o oră care a trecut între timp', async () => {
      vi.useFakeTimers({ now: new Date('2096-01-03T06:59:00Z') });
      const api = service({ page: offered });
      await open(api);
      fireEvent.click(button('09:00'));
      vi.setSystemTime(new Date('2096-01-03T07:00:10Z'));
      await submit(note());
      expect(api.send).not.toHaveBeenCalled();
      expect(screen.getByText(/Ora aleasă a trecut/)).toBeVisible();
      expect(screen.queryByRole('button', { name: '09:00' })).toBeNull();
    });
  });

  describe('cu chestionare', () => {
    const asked: PublishedPage = { ...page, scales: ['phq9', 'gad7'] };
    const filled: FilledScale = {
      scale: 'phq9',
      answers: [1, 1, 1, 1, 1, 1, 1, 1, 0],
      difficulty: 1,
      at: reply.sentAt,
    };
    const question = (text: string) =>
      screen.getByRole('group', { name: (name) => name.includes(text) });
    const answer = (text: string, option: string) =>
      fireEvent.click(within(question(text)).getByRole('radio', { name: option }));
    const answerAll = (items: readonly string[], option: string) => {
      for (const item of items) answer(item, option);
    };
    const last = PHQ9_ITEMS[8];
    const help = () => screen.queryByRole('group', { name: /vorbește cu cineva acum/ });

    it('trimite un chestionar întreg, cu textul oficial, și îl lasă deoparte pe cel neînceput', async () => {
      const api = service({ page: asked });
      await open(api);
      expect(screen.queryByRole('radio')).toBeNull();
      fireEvent.click(button('Completează PHQ-9'));
      expect(button('Ascunde PHQ-9')).toHaveAttribute('aria-expanded', 'true');
      for (const text of [PHQ9_TITLE, PHQ9_INSTRUCTION, PFIZER_SCALE_LICENSE])
        expect(screen.getByText(text)).toBeVisible();
      answerAll(PHQ9_ITEMS, 'Câteva zile');
      answer(PHQ9_ITEMS[0], 'Aproape zilnic');
      answer(PHQ9_DIFFICULTY_QUESTION, 'Oarecum');
      expect(screen.queryByText(/scor/i)).toBeNull();
      await submit(note());
      expect(api.send).toHaveBeenCalledExactlyOnceWith({
        answers: [],
        note: '',
        work: '',
        sentAt: expect.any(String),
        publishedAt: page.publishedAt,
        scales: [
          {
            scale: 'phq9',
            answers: [3, 1, 1, 1, 1, 1, 1, 1, 1],
            difficulty: 1,
            at: expect.any(String),
          },
        ],
      });
      // Folded again once sent, and still there to look at.
      expect(screen.queryByRole('radio')).toBeNull();
      expect(button('Vezi răspunsurile PHQ-9')).toBeVisible();
      expect(button('Completează GAD-7')).toBeVisible();
    });

    it('trimite punctele din formular, și la întrebările numărate invers', async () => {
      const api = service({ page: { ...page, scales: ['who5', 'core10'] } });
      await open(api);
      fireEvent.click(button('Completează WHO-5'));
      answerAll(SCALE_FORMS.who5.items, 'Majoritatea timpului');
      fireEvent.click(button('Ascunde WHO-5'));
      fireEvent.click(button('Completează CORE-10'));
      expect(screen.getByText(new RegExp(SCALE_FORMS.core10.license.slice(0, 20)))).toBeVisible();
      answerAll(SCALE_FORMS.core10.items, 'rar');
      await submit(note());
      expect(vi.mocked(api.send).mock.calls[0]?.[0].scales).toMatchObject([
        { scale: 'who5', answers: [4, 4, 4, 4, 4], difficulty: null },
        { scale: 'core10', answers: [1, 3, 3, 1, 1, 1, 1, 1, 1, 1], difficulty: null },
      ]);
    });

    it('arată ajutorul chiar sub întrebarea despre auto-vătămare, cu linia copiilor pentru ei', async () => {
      await open(service({ page: { ...page, scales: ['ypcore', 'core10'] } }));
      fireEvent.click(button('Completează YP-CORE'));
      // Zero on a reversed question is the best answer, and nothing here is a signal.
      answer(SCALE_FORMS.ypcore.items[4] ?? '', 'deloc');
      answer('M-am gândit să mă rănesc', 'deloc');
      expect(help()).toBeNull();
      answer('M-am gândit să mă rănesc', 'rar');
      expect(help()).toHaveTextContent('Telefonul Copilului');
      expect(question('M-am gândit să mă rănesc').nextElementSibling?.contains(help())).toBe(true);
      fireEvent.click(button('Ascunde YP-CORE'));
      expect(help()).toBeVisible();
    });

    it('spune ce a rămas fără răspuns, duce la prima întrebare și nu trimite nimic', async () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      const api = service({ page: asked });
      await open(api);
      fireEvent.click(button('Completează PHQ-9'));
      answer(PHQ9_ITEMS[0], 'Deloc');
      answer(PHQ9_ITEMS[2], 'Deloc');
      expect(screen.getByText('2 din 9 răspunsuri')).toBeVisible();
      fireEvent.click(button('Ascunde PHQ-9'));
      await submit(note());
      expect(api.send).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'La PHQ-9 mai sunt 7 întrebări fără răspuns.',
      );
      expect(within(question(PHQ9_ITEMS[1])).getByRole('radio', { name: 'Deloc' })).toHaveFocus();
      // Safari scrolls to a focused field later, and any other scroll meanwhile cancels it.
      expect(scroll.mock.contexts).toEqual([question(PHQ9_ITEMS[1])]);
      expect(question(PHQ9_ITEMS[1])).toHaveTextContent('Alege un răspuns');
      expect(question(PHQ9_ITEMS[0])).not.toHaveTextContent('Alege un răspuns');
      fireEvent.click(button('Golește PHQ-9'));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(button('Trimite răspunsul')).toBeDisabled();
    });

    it('arată pe loc unde se poate cere ajutor când răspunsul la întrebarea 9 este pozitiv', async () => {
      const api = service({ page: asked });
      await open(api);
      fireEvent.click(button('Completează PHQ-9'));
      answerAll(PHQ9_ITEMS, 'Deloc');
      expect(help()).toBeNull();
      answer(last, 'Câteva zile');
      const box = help();
      if (!box) throw Error('missing help');
      expect(box).toHaveTextContent('Terapeutul nu primește o alertă');
      const numbers = within(box)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'));
      expect(numbers).toEqual(['tel:112', 'tel:0374456420', 'tel:0800801200']);
      expect(box).toHaveTextContent('vineri, sâmbătă și duminică, 19:00–07:00');
      answer(last, 'Deloc');
      expect(help()).toBeNull();
      answer(last, 'Aproape zilnic');
      await submit(note());
      expect(screen.queryByRole('radio')).toBeNull();
      expect(help()).toBeVisible();
    });

    it('spune fiecărui pacient, o singură dată, că răspunsul nu este citit imediat', async () => {
      await open(service({ page: asked }));
      expect(screen.getByText(/nu imediat/)).toBeVisible();
      expect(screen.getByRole('link', { name: '112' })).toHaveAttribute('href', 'tel:112');
    });

    it('păstrează data completării când se schimbă altceva din răspuns', async () => {
      const api = service({ page: asked, reply: { ...reply, scales: [filled] } });
      await open(api);
      fireEvent.click(button('Vezi răspunsurile PHQ-9'));
      expect(
        within(question(PHQ9_ITEMS[3])).getByRole('radio', { name: 'Câteva zile' }),
      ).toBeChecked();
      expect(button('Actualizează răspunsul')).toBeDisabled();
      change(note(), 'Alt mesaj');
      await submit(note());
      expect(vi.mocked(api.send).mock.calls[0]?.[0]).toMatchObject({
        note: 'Alt mesaj',
        scales: [filled],
      });
    });

    it('trece la data nouă un chestionar corectat', async () => {
      const api = service({ page: asked, reply: { ...reply, scales: [filled] } });
      await open(api);
      fireEvent.click(button('Vezi răspunsurile PHQ-9'));
      answer(PHQ9_ITEMS[0], 'Deloc');
      await submit(note());
      const sent = vi.mocked(api.send).mock.calls[0]?.[0];
      expect(sent?.scales?.[0]?.answers[0]).toBe(0);
      expect(sent?.scales?.[0]?.at).toBe(sent?.sentAt);
    });

    it('nu pierde un chestionar netrimis când terapeutul actualizează pagina', async () => {
      const api = service({ page: asked });
      const latest = service({
        revision: 2,
        page: { ...asked, message: 'Mesaj nou', publishedAt: '2026-01-03T00:00:00.001Z' },
      });
      vi.mocked(api.refresh).mockResolvedValue(latest);
      await open(api);
      fireEvent.click(button('Completează GAD-7'));
      answerAll(GAD7_ITEMS, 'Peste jumătate din zile');
      await submit(note());
      expect(api.send).not.toHaveBeenCalled();
      await userEvent.setup().click(button('Vezi versiunea nouă'));
      expect(button('Vezi răspunsurile GAD-7')).toBeVisible();
      await submit(note());
      expect(vi.mocked(latest.send).mock.calls[0]?.[0].scales).toEqual([
        { scale: 'gad7', answers: Array(7).fill(2), difficulty: null, at: expect.any(String) },
      ]);
    });

    it('începe de la zero un chestionar cerut din nou în altă versiune', async () => {
      const api = service({
        page: { ...asked, publishedAt: '2026-01-09T00:00:00.000Z' },
        reply: { ...reply, scales: [filled] },
      });
      await open(api);
      expect(button('Completează PHQ-9')).toBeVisible();
      fireEvent.click(screen.getByText(/Ultimul răspuns/));
      expect(screen.getByText('Chestionar PHQ-9 completat')).toBeVisible();
    });
  });
});
