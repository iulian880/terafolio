import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import {
  b64u,
  KDF_DEFAULT,
  LEGAL_VERSION,
  PRIVACY_NOTICE_VERSION,
  type MeResponse,
} from '@terafolio/shared';
import { routes } from '../../router';
import { enter, useSession } from '../auth/auth-state';
import { vault } from '../../local/vault';
import { wipeLocal } from '../../local/db';
import { api, ApiError } from '../../api/client';
import { t } from '../../text/ro';
import { RegisterScreen } from '../onboarding/RegisterScreen';
import { LEGAL_DOCS, type LegalDoc, type LegalSection } from './legal-docs';
import {
  EXPRESS_CLAUSES_SECTION,
  LEGAL_PATHS,
  legalVersionLabel,
  TERMS_UPDATE_ROUTE,
  type LegalDocId,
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

function sectionText(section: LegalSection): string {
  return section.blocks
    .flatMap((block) =>
      typeof block === 'string' ? block : 'list' in block ? block.list : block.sub,
    )
    .join('\n');
}
function docText(doc: LegalDoc): string {
  return [
    doc.title,
    ...doc.intro,
    ...[...doc.sections, ...(doc.annexes ?? [])].flatMap((s) => [s.title, sectionText(s)]),
  ].join('\n');
}
/** One section, so that a promise is checked where the reader looks for it. */
function part(id: LegalDocId, section: string): string {
  const doc = LEGAL_DOCS[id];
  const found = [...doc.sections, ...(doc.annexes ?? [])].find((s) => s.id === section);
  if (!found) throw Error(`${id} has no section ${section}`);
  return sectionText(found);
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
        t.legal.version(
          legalVersionLabel(id === 'confidentialitate' ? PRIVACY_NOTICE_VERSION : LEGAL_VERSION),
        ),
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
    expect(legalVersionLabel('2026-12-17')).toBe('17 decembrie 2026');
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

  describe('match what the application does', () => {
    it.each<[string, LegalDocId, string, RegExp]>([
      // What is kept for each account, next to its email address (registered-accounts.ts, presence.ts).
      [
        'the use of each account, and that the administrator sees it',
        'confidentialitate',
        'date',
        /numărul autentificărilor[^]*timpul total[^]*prima și ultima zi[^]*Administratorul[^]*emailul[^]*numai în totaluri/,
      ],
      [
        'how to stop the measuring of time',
        'confidentialitate',
        'date',
        /Do Not Track[^]*timpul[^]*numărul autentificărilor rămâne/,
      ],
      [
        'what the counters against abuse are tied to',
        'confidentialitate',
        'date',
        /IP-ul trunchiat, de o amprentă a adresei de email, de cont sau de sesiune/,
      ],
      [
        'the vote on improvements',
        'confidentialitate',
        'date',
        /votezi[^]*totalul pe zi și categorie/,
      ],
      // recovery-code.ts, recovery.ts: the code is emailed only when the box is ticked.
      [
        'when the recovery code is emailed',
        'confidentialitate',
        'date',
        /numai dacă bifezi[^]*la înregistrare[^]*din Setări sau după recuperarea contului[^]*Dacă nu bifezi, codul nu ajunge la noi/,
      ],
      ['the notice of every sign-in', 'confidentialitate', 'date', /fiecare conectare/],
      // google.ts, apple.ts
      [
        'what is read from the connected calendar',
        'confidentialitate',
        'date',
        /orele evenimentelor[^]*numai la calendarele create de Terafolio[^]*Limited Use/,
      ],
      ['the Apple app password', 'confidentialitate', 'date', /parola specifică aplicației/],
      // passkey.ts, library-utils.ts, calendar-utils.ts, discretion.ts
      [
        'unlocking with a fingerprint or a face',
        'confidentialitate',
        'dispozitiv',
        /amprenta sau fața[^]*nu ajung la noi/,
      ],
      ['display preferences', 'confidentialitate', 'dispozitiv', /preferințe de afișare/],
      // Regulamentul (UE) 2016/679, art. 13 alin. (2) lit. e) și art. 21 alin. (4).
      ['which data an account needs', 'confidentialitate', 'date', /fără ele nu putem crea contul/],
      [
        'the right to object, apart from the others',
        'confidentialitate',
        'drepturi',
        /Dreptul de a te opune[^]*interesul nostru legitim/,
      ],
      // The patient has no account and never sees the other sections.
      [
        'whom a patient asks, and what the server keeps about the visit',
        'confidentialitate',
        'pacienti',
        /Terapeutul tău este operatorul[^]*nu le putem citi[^]*copiile de siguranță[^]*IP trunchiată[^]*Linkul și codul nu apar[^]*112/,
      ],
      [
        'that the portal is not for emergencies',
        'termeni',
        'destinatie',
        /nu este un canal pentru urgențe[^]*numai când deschizi aplicația[^]*Nu trimitem alerte/,
      ],
      ['who fills in the scales', 'termeni', 'destinatie', /completate de tine sau de client/],
      [
        'the recovery code in the mailbox',
        'termeni',
        'cont',
        /prin email numai dacă bifezi[^]*nu îl păstrăm[^]*șterge mesajul[^]*Dacă nu bifezi opțiunea, codul nu ajunge la noi/,
      ],
      [
        'what clients must be told about',
        'termeni',
        'date-clienti',
        /portalul[^]*mementourile[^]*calendarul Google sau Apple/,
      ],
      ['the calendar exception', 'termeni', 'continut', /ora, durata și codul clientului/],
      ['that the agreement is only a model', 'termeni', 'garantii', /acordul terapeutic/],
      // Regulamentul (UE) 2022/2065, art. 11, 12, 14 și 17.
      [
        'the point of contact',
        'termeni',
        'furnizor',
        /punctul unic de contact[^]*română[^]*engleză/,
      ],
      ['how misuse is looked into', 'termeni', 'utilizare', /o analizează o persoană/],
      ['why an account is suspended', 'termeni', 'suspendare', /motivul[^]*contesta/],
      ['what stays in the outside calendar', 'termeni', 'suspendare', /rămân în acel calendar/],
      ['leaving with all the data', 'termeni', 'backup', /pleca oricând[^]*fără costuri/],
      [
        'the operations of the portal and of the calendar',
        'acord-prelucrare',
        'obiect',
        /portal[^]*Google sau Apple[^]*la cererea Operatorului/,
      ],
      [
        'how long an invitation lasts',
        'acord-prelucrare',
        'durata',
        /cel mult 90 de zile[^]*copiile de siguranță/,
      ],
      [
        'the calendar exception',
        'acord-prelucrare',
        'date',
        /cu o singură excepție[^]*ora, durata și codul clientului[^]*Nu se păstrează/,
      ],
      [
        'what the instructions include',
        'acord-prelucrare',
        'instructiuni',
        /portal[^]*calendarului/,
      ],
      [
        'that Google and Apple are not subprocessors',
        'acord-prelucrare',
        'subprocesatori',
        /Google și Apple nu sunt subprocesatori/,
      ],
      [
        'what a breach of the server may reveal',
        'acord-prelucrare',
        'incalcari',
        /aflate în tranzit[^]*codul de recuperare/,
      ],
      ['the end of the invitations', 'acord-prelucrare', 'stergere', /invitațiile din portal/],
      [
        'the calendar outside the EEA',
        'acord-prelucrare',
        'transferuri',
        /Google sau Apple[^]*SEE/,
      ],
      [
        'that an email carries the recovery code only on request',
        'acord-prelucrare',
        'anexa-1',
        /Numai dacă Operatorul bifează[^]*codul de recuperare[^]*Brevo nu are acces la datele criptate/,
      ],
      [
        'that the code passes through only on request',
        'acord-prelucrare',
        'anexa-2',
        /nu ajunge la server decât dacă Operatorul cere[^]*doar cât durează trimiterea/,
      ],
    ])('and say %s (%s, %s)', (_, id, section, said) => {
      expect(part(id, section)).toMatch(said);
    });

    it('and no longer say what stopped being true', () => {
      const all = Object.values(LEGAL_DOCS).map(docText).join('\n');
      for (const old of [
        'ajung la Persoana împuternicită doar criptate',
        'o singură dată, la înregistrare',
        'scale clinice completate de tine,',
        'nu are cheile',
        'chei pe care Persoana împuternicită nu le cunoaște;',
      ])
        expect(all).not.toContain(old);
    });
  });

  it('opens at the section a link names', async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function () {
      seen.push(this.id);
    };
    try {
      useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
      const router = createMemoryRouter(routes, {
        initialEntries: [LEGAL_PATHS.confidentialitate + '#pacienti'],
      });
      render(<RouterProvider router={router} />);
      await screen.findByRole('heading', { level: 1, name: t.legal.privacy });
      // The heading is on the page one moment before the effect that scrolls.
      await waitFor(() => expect(seen).toContain('pacienti'));
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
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
    // What is new, before the documents themselves; only the accepted ones are named as accepted.
    const news = screen.getByRole('region', { name: t.legal.update.changesTitle });
    expect(
      within(news)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([...t.legal.update.changes]);
    expect(t.legal.update.hint('1 mai 2027')).not.toContain('politicii de confidențialitate se');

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
