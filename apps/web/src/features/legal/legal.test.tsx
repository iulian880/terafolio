import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { b64u, KDF_DEFAULT, LEGAL_VERSION, type MeResponse } from '@dc/shared';
import { routes } from '../../router';
import { enter, useSession } from '../auth/auth-state';
import { vault } from '../../local/vault';
import { wipeLocal } from '../../local/db';
import { api, ApiError } from '../../api/client';
import { t } from '../../text/ro';
import { RegisterScreen } from '../onboarding/RegisterScreen';
import { LEGAL_DOCS, type LegalDoc } from './legal-docs';
import {
  EXPRESS_CLAUSES_SECTION,
  LEGAL_PATHS,
  legalVersionLabel,
  TERMS_UPDATE_ROUTE,
} from './legal-meta';

vi.mock('../../sync/engine', () => ({
  createSyncEngine: () => ({ start: vi.fn(), stop: vi.fn(), syncNow: vi.fn() }),
}));

const USER_ID = '0193b0c0-0000-7000-8000-0000000000aa';
const ME: MeResponse = {
  userId: USER_ID,
  email: 'terapeut@exemplu.ro',
  stage: 'full',
  emailVerified: true,
  totpEnabled: true,
  recoverySet: true,
  kdfSalt: b64u.encode(new Uint8Array(16).fill(1)),
  kdfParams: { ...KDF_DEFAULT },
  pendingTotpReset: null,
  termsVersion: LEGAL_VERSION,
};
const TITLES = {
  termeni: t.legal.terms,
  confidentialitate: t.legal.privacy,
  'acord-prelucrare': t.legal.dpa,
} as const;

function docText(doc: LegalDoc): string {
  const parts: string[] = [doc.title, ...doc.intro];
  for (const section of [...doc.sections, ...(doc.annexes ?? [])]) {
    parts.push(section.title);
    for (const block of section.blocks) {
      if (typeof block === 'string') parts.push(block);
      else if ('list' in block) parts.push(...block.list);
      else parts.push(block.sub);
    }
  }
  return parts.join('\n');
}

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await vault.lock();
  await wipeLocal();
  useSession.setState({ me: null, route: '', engine: undefined });
});

describe('legal documents', () => {
  it.each(Object.entries(LEGAL_PATHS))('%s is a public page with its version', async (id, path) => {
    useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    const title = TITLES[id as keyof typeof TITLES];
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(router.state.location.pathname).toBe(path);
    expect(
      screen.getByText(
        t.legal.version(id === 'confidentialitate' ? '22 decembrie 2026' : legalVersionLabel()),
      ),
    ).toBeVisible();
  });

  it('stays readable from inside the workspace', async () => {
    await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    useSession.setState({ me: ME, route: '/astazi', epoch: vault.epoch });
    const router = createMemoryRouter(routes, { initialEntries: [LEGAL_PATHS.termeni] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { level: 1, name: t.legal.terms })).toBeVisible();
    expect(router.state.location.pathname).toBe(LEGAL_PATHS.termeni);
  });

  it('shows the version date in Romanian', () => {
    expect(legalVersionLabel()).toBe('17 decembrie 2026');
  });

  it('lists the clauses that need express acceptance in the section the consent box names', () => {
    const ids = LEGAL_DOCS.termeni.sections.map((section) => section.id);
    expect(ids.indexOf('clauze-exprese') + 1).toBe(EXPRESS_CLAUSES_SECTION);
    expect(t.legal.consentExpress(EXPRESS_CLAUSES_SECTION)).toContain(
      `secțiunea ${EXPRESS_CLAUSES_SECTION}`,
    );
    // The express-acceptance list cites these sections by number: keep them where it says.
    const cited = { 4: 'beta', 10: 'disponibilitate', 11: 'suspendare', 12: 'garantii' } as const;
    const more = { 13: 'raspundere', 14: 'despagubire', 15: 'modificari', 16: 'cesiune' } as const;
    for (const [n, id] of Object.entries({ ...cited, ...more, 17: 'litigii' }))
      expect(ids[Number(n) - 1]).toBe(id);
  });

  it('says in the terms that the app is not a medical device and that the therapist decides', () => {
    const text = docText(LEGAL_DOCS.termeni);
    expect(text).toContain('Nu este un dispozitiv medical');
    expect(text).toContain('îți aparțin în exclusivitate');
    expect(text).toContain('Codul civil');
  });

  it('names the provider, the contact details and the supervisory authority in the privacy notice', () => {
    const text = docText(LEGAL_DOCS.confidentialitate);
    for (const needle of [
      'Iulian Petcu',
      t.contact.email,
      t.contact.phone,
      'ANSPDCP',
      'Brevo',
      'Tailscale',
      'clauzele contractuale standard',
      '90 de zile',
      '30 de zile',
    ])
      expect(text).toContain(needle);
  });

  it('says in the privacy notice who answers for the portal, what stays readable and until when', () => {
    const text = docText(LEGAL_DOCS.confidentialitate);
    expect(text).toContain('Portalul pacientului');
    expect(text).toContain('se criptează în browserul pacientului');
    expect(text).toContain('codul de acces nu ajung la noi');
    expect(text).toContain('7, 30 sau 90 de zile');
  });

  it('says in the privacy notice what a connected Google or Apple calendar receives', () => {
    const text = docText(LEGAL_DOCS.confidentialitate);
    expect(text).toContain('către Google sau Apple, numai dacă îți conectezi calendarul');
    expect(text).toContain('ora, durata și codul clientului');
    expect(text).toContain('Nu le păstrăm');
  });

  it('covers in the processing agreement everything art. 28 GDPR asks for', () => {
    const ids = LEGAL_DOCS['acord-prelucrare'].sections.map((section) => section.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'obiect',
        'durata',
        'date',
        'instructiuni',
        'confidentialitate',
        'securitate',
        'subprocesatori',
        'drepturi',
        'asistenta',
        'incalcari',
        'stergere',
        'audit',
      ]),
    );
    expect(LEGAL_DOCS['acord-prelucrare'].annexes?.map((annex) => annex.id)).toEqual([
      'anexa-1',
      'anexa-2',
    ]);
  });

  it('creates an account only after the documents and the express clauses are accepted', async () => {
    const user = userEvent.setup();
    const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(409, 'email_taken'));
    render(
      <MemoryRouter initialEntries={['/inregistrare']}>
        <RegisterScreen />
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText(t.auth.emailLabel), 'ana@example.com');
    await user.type(screen.getByLabelText(t.auth.newPasswordLabel), 'parola-lunga-123');
    await user.type(screen.getByLabelText(t.auth.confirmPasswordLabel), 'parola-lunga-123');
    const create = screen.getByRole('button', { name: t.auth.registerSubmit });
    expect(create).toBeDisabled();

    const terms = screen.getByRole('checkbox', { name: /Am citit și accept/ });
    const express = screen.getByRole('checkbox', { name: /Accept în mod expres/ });
    for (const [name, path] of [
      [t.legal.termsLink, LEGAL_PATHS.termeni],
      [t.legal.dpa, LEGAL_PATHS['acord-prelucrare']],
      [t.legal.privacy, LEGAL_PATHS.confidentialitate],
    ] as const) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', path);
      expect(link).toHaveAttribute('target', '_blank');
    }
    await user.click(terms);
    expect(create).toBeDisabled();
    await user.click(express);
    expect(create).toBeEnabled();

    await user.click(create);
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]?.[0]).toBe('/auth/register');
    expect(post.mock.calls[0]?.[1]).toMatchObject({ termsVersion: LEGAL_VERSION });
  });

  it('asks an account that accepted older documents to accept the new ones before the workspace', async () => {
    await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    useSession.setState({
      me: { ...ME, termsVersion: '2000-01-01' },
      route: '/deblocare',
      epoch: vault.epoch,
    });
    await enter();
    expect(useSession.getState().route).toBe('/documente-actualizate');
  });

  it('keeps the workspace closed until the new documents are accepted, except backup and account deletion', async () => {
    await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    useSession.setState({
      me: { ...ME, termsVersion: '2000-01-01' },
      route: TERMS_UPDATE_ROUTE,
      epoch: vault.epoch,
    });
    vi.spyOn(api, 'get').mockResolvedValue(ME);
    const router = createMemoryRouter(routes, { initialEntries: ['/biblioteca'] });
    render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: t.legal.update.title }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(TERMS_UPDATE_ROUTE);

    for (const exit of ['/setari/backup', '/setari/cont']) {
      await act(() => router.navigate(exit));
      expect(router.state.location.pathname).toBe(exit);
    }
    await act(() => router.navigate('/setari/securitate'));
    expect(router.state.location.pathname).toBe(TERMS_UPDATE_ROUTE);
  });

  it('records the acceptance of the new documents and then opens the workspace', async () => {
    const user = userEvent.setup();
    await vault.unlock({ userId: USER_ID, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    useSession.setState({
      me: { ...ME, termsVersion: '2000-01-01' },
      route: '/documente-actualizate',
      epoch: vault.epoch,
    });
    const post = vi.spyOn(api, 'post').mockResolvedValue(undefined);
    vi.spyOn(api, 'get').mockResolvedValue(ME);
    const router = createMemoryRouter(routes, { initialEntries: ['/documente-actualizate'] });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: t.legal.update.title }),
    ).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: /Am citit și accept/ }));
    await user.click(screen.getByRole('checkbox', { name: /Accept în mod expres/ }));
    await user.click(screen.getByRole('button', { name: t.legal.update.submit }));

    await waitFor(() => expect(useSession.getState().route).toBe('/astazi'));
    expect(post.mock.calls[0]?.[0]).toBe('/auth/terms');
    expect(post.mock.calls[0]?.[1]).toEqual({ version: LEGAL_VERSION });
  });
});
