import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { PUBLIC_PAGES, resourceIds, type ResourceId } from '@terafolio/shared';
import { prerender } from '../../prerender';
import { GuideScreen } from './GuideScreen';
import { guides } from './guides';

function open(id: ResourceId) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[PUBLIC_PAGES[id]]}>
      <GuideScreen id={id} />
    </MemoryRouter>,
  );
  return user;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Resurse publice', () => {
  it('pre-renders every public resource with its own heading, canonical and JSON-LD', () => {
    const pages = prerender();
    for (const id of resourceIds) {
      const page = pages[id];
      if (!page) throw new Error('Public resource missing: ' + id);
      const origin = 'https://terafolio.invalid';
      expect(page.css).toBe('landing');
      expect(page.head).toContain('rel="canonical" href="' + origin + PUBLIC_PAGES[id] + '"');
      expect(page.head).toContain('application/ld+json');
      expect(page.body).toContain('<h1');
      expect(page.body).toContain(page.title.replace(' | Terafolio', ''));
      if (id in guides) expect(page.head).toContain('"@type":"Article"');
    }
  });

  it('searches headings, steps and answers locally, ignoring Romanian accents', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const user = open('help');
    const search = screen.getByRole('searchbox');
    await user.type(search, 'plati sedinte');
    expect(screen.getByRole('link', { name: /evidența plăților/ })).toHaveAttribute(
      'href',
      PUBLIC_PAGES.payments,
    );
    await user.clear(search);
    await user.type(search, 'phq9');
    expect(screen.getByRole('link', { name: /PHQ-9/ })).toHaveAttribute(
      'href',
      PUBLIC_PAGES.scales,
    );
    await user.clear(search);
    await user.type(search, 'adresa de email');
    expect(screen.getByText('Cât costă?')).toBeVisible();
    await user.type(search, 'absent');
    expect(screen.getByRole('status')).toHaveTextContent('Niciun rezultat');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['chestionar portal', PUBLIC_PAGES.scales],
    ['memento whatsapp', PUBLIC_PAGES.calendar],
  ])('finds the guide for "%s"', async (words, href) => {
    const user = open('help');
    await user.type(screen.getByRole('searchbox'), words);
    const guides = within(screen.getByRole('navigation', { name: 'Ghiduri' }));
    expect(guides.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([href]);
  });

  it.each([
    ['raspuns pacient', 'Cum aflu că mi-a răspuns un pacient?'],
    ['scris sedinta', 'Cum găsesc ceva ce am scris într-o ședință?'],
    ['acord terapeutic', 'Are aplicația un model de acord terapeutic?'],
  ])('answers "%s"', async (words, question) => {
    const user = open('help');
    await user.type(screen.getByRole('searchbox'), words);
    expect(screen.getByText(question)).toBeVisible();
  });

  it('opens the news with what is new in the practice', () => {
    open('updates');
    const [, ...news] = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(news.slice(0, 7)).toEqual([
      'Răspunsurile pacienților, în Astăzi',
      'Chitanțe pentru plățile cash',
      'Programări cerute din portal',
      'Cinci chestionare, completate acasă',
      'Mementouri pentru mâine',
      'Căutare în tot ce ai scris',
      'Acord terapeutic și informare GDPR',
    ]);
  });

  it('places focus immediately on the chosen example without stealing it from the first edit', async () => {
    const user = open('demo');
    const demo = within(screen.getByRole('region', { name: 'Cabinet demonstrativ' }));
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
    await user.click(demo.getByRole('button', { name: /Ana M/ }));
    expect(demo.getByRole('heading', { name: /Protocol ACCPI/ })).toHaveFocus();
    const note = demo.getByRole('textbox', { name: /Ce am lucrat/ });
    await user.type(note, 'E');
    for (const fn of frames.splice(0)) fn(16);
    await user.keyboard('xemplu');
    expect(note).toHaveFocus();
    expect(note).toHaveValue('Exemplu');
  });

  it('keeps fake protocols separate, toggles attendance and resets without sending edits', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const user = open('demo');
    const demo = within(screen.getByRole('region', { name: 'Cabinet demonstrativ' }));
    const action = (name: RegExp) => demo.getByRole('button', { name });
    await user.click(action(/Ana M/));
    expect(demo.getAllByRole('textbox')).toHaveLength(5);
    const note = () => demo.getByRole('textbox', { name: /Ce am lucrat/ });
    await user.type(note(), 'Exemplu fictiv');
    await user.click(action(/Dosare/));
    await user.click(action(/Dan L/));
    expect(note()).toHaveValue('');
    await user.click(action(/Agendă/));
    await user.click(action(/Confirmă programarea pentru Ana/));
    expect(demo.getByText(/1 din 3/)).toBeVisible();
    await user.click(action(/Dosare/));
    await user.click(action(/Ana M/));
    expect(note()).toHaveValue('Exemplu fictiv');
    await user.click(action(/Reia demo/));
    await user.click(action(/Protocol/));
    expect(note()).toHaveValue('');
    await user.click(action(/Agendă/));
    expect(demo.getByText(/0 din 3/)).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not trust an HTML fallback and retries without sending credentials', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('<html></html>'))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    const user = open('status');
    expect(await screen.findByText('Nu am putut contacta serverul')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Verifică din nou' }));
    expect(await screen.findByText('Serverul răspunde')).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(
      '/api/healthz',
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }),
    );
  });
});
