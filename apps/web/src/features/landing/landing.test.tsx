import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { LandingScreen } from './LandingScreen';

const HEADLINE = 'Tot cabinetul tău, într-un loc sigur și accesibil de oriunde.';

function renderLanding() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/bun-venit']}>
      <LandingScreen />
    </MemoryRouter>,
  );
  return user;
}

afterEach(cleanup);

describe('LandingScreen', () => {
  it('shows the headline, CTA and beta line', () => {
    renderLanding();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HEADLINE);
    const ctas = screen.getAllByRole('link', { name: 'Creează cont gratuit' });
    expect(ctas.length).toBeGreaterThan(0);
    for (const cta of ctas) expect(cta).toHaveAttribute('href', '/inregistrare');
    const logins = screen.getAllByRole('link', { name: 'Am deja cont' });
    for (const login of logins) expect(login).toHaveAttribute('href', '/autentificare');
    expect(screen.getAllByText('Gratuit cât timp aplicația e în beta.').length).toBeGreaterThan(0);
    const text = document.body.textContent ?? '';
    for (const banned of ['pentru totdeauna', 'după beta', 'GDPR', 'certificat']) {
      expect(text).not.toContain(banned);
    }
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('opens a binder from the shelf', async () => {
    const user = renderLanding();
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
    expect(tabs).toHaveLength(6);
    expect(screen.getByRole('tab', { name: 'Protocol ACCPI' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.click(screen.getByRole('tab', { name: 'Plăți' }));
    expect(screen.getByRole('tab', { name: 'Plăți' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Plăți' })).toBeVisible();
  });

  it('moves through binders with the keyboard', async () => {
    const user = renderLanding();
    const first = screen.getByRole('tab', { name: 'Protocol ACCPI' });
    first.focus();
    await user.keyboard('{ArrowRight}');
    const second = screen.getByRole('tab', { name: 'Programări' });
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Securitate' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Securitate' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const focusable = screen.getAllByRole('tab').filter((tab) => tab.tabIndex === 0);
    expect(focusable).toHaveLength(1);
    expect(focusable[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('links to the protection section', () => {
    renderLanding();
    expect(screen.getByRole('link', { name: 'Vezi cum îți protejează datele' })).toHaveAttribute(
      'href',
      '#protectie',
    );
    const section = document.getElementById('protectie');
    expect(section).not.toBeNull();
    expect(within(section as HTMLElement).getByRole('heading', { level: 2 })).toBeVisible();
  });

  it('labels the pulled page with its binder', async () => {
    const user = renderLanding();
    await user.click(screen.getByRole('tab', { name: 'Scale clinice' }));
    expect(within(screen.getByRole('tabpanel')).getByText('Scale clinice')).toBeVisible();
  });

  it('opens a binder from the table of contents', async () => {
    const user = renderLanding();
    const contents = screen.getByRole('list', { name: 'Cuprinsul dosarelor' });
    await user.click(within(contents).getByRole('button', { name: /^Supervizare/ }));
    const tab = screen.getByRole('tab', { name: 'Supervizare' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(tab).toHaveFocus());
  });

  it('states only verified security claims', () => {
    renderLanding();
    expect(document.body.textContent).not.toContain('Cheia rămâne la tine');
    // The server does receive the email in plain text: never say it gets only encrypted data.
    expect(document.body.textContent).not.toContain('primește doar date criptate');
  });

  it('puts the binder page after the spines and lets it take focus', () => {
    renderLanding();
    const tablist = screen.getByRole('tablist');
    const panel = screen.getByRole('tabpanel');
    expect(tablist.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel).toHaveAttribute('tabindex', '0');
  });

  it('lets visitors reach the developer by email and phone', () => {
    renderLanding();
    for (const link of screen.getAllByRole('link', { name: 'petcuiulian@icloud.com' }))
      expect(link).toHaveAttribute('href', 'mailto:petcuiulian@icloud.com');
    for (const link of screen.getAllByRole('link', { name: '+40 747 102 040' }))
      expect(link).toHaveAttribute('href', 'tel:+40747102040');
  });

  it('says exactly what the server keeps', () => {
    renderLanding();
    const text = document.body.textContent ?? '';
    // The server also keeps the account email and how much the account is used, in plain text.
    expect(text).not.toContain('doar date pe care nu le poate citi');
    expect(text).toContain('Știe emailul contului și câteva date despre folosirea lui');
    // An exported file has the number of the dossier; a connected calendar receives the code.
    expect(text).not.toContain('fără codurile clienților');
  });

  it('links to the terms, the privacy notice and the processing agreement', () => {
    renderLanding();
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByRole('link', { name: 'Termeni și condiții' })).toHaveAttribute(
      'href',
      '/termeni',
    );
    expect(footer.getByRole('link', { name: 'Politica de confidențialitate' })).toHaveAttribute(
      'href',
      '/confidentialitate',
    );
    expect(footer.getByRole('link', { name: 'Acordul de prelucrare a datelor' })).toHaveAttribute(
      'href',
      '/acord-prelucrare',
    );
  });

  it('credits the developer', () => {
    renderLanding();
    expect(
      screen.getAllByText(
        'Construit de Iulian Petcu, dezvoltator, pentru psihoterapeuții din România.',
      ).length,
    ).toBeGreaterThan(0);
  });
});
