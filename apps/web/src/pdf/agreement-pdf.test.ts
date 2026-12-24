import { resolve } from 'node:path';
import { PROFILE_DEFAULTS, type ProfileData } from '@terafolio/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { pageCommands, placedTexts, texts } from '../test-pdf';
import { agreementDocument, buildAgreementPdf, type AgreementPdfInput } from './agreement-pdf';
import { registerPdfFonts } from './fonts';

const profile: ProfileData = {
  ...PROFILE_DEFAULTS,
  therapistName: 'Ioana Pop',
  practiceName: 'Cabinet Individual de Psihologie Pop Ioana',
  practiceAddress: 'Str. Lalelelor nr. 3, Cluj-Napoca',
  practicePhone: '0712 345 678',
  practiceEmail: 'cabinet@exemplu.ro',
  practiceTaxId: 'RO12345678',
  practiceLicence: 'atestat 01234',
  therapyForm: 'psihoterapie integrativă',
  inSupervision: true,
};
const input: AgreementPdfInput = {
  profile,
  signer: 'client',
  name: 'Ștefania Marin',
  client: { fee: 250, frequency: 'bilunar' },
};
const words = (patch: Partial<AgreementPdfInput> = {}) =>
  texts(agreementDocument({ ...input, ...patch })).join('\n');

beforeAll(() =>
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
    mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
  }),
);

describe('therapy agreement PDF', () => {
  it('is filled in from the practice, the client and the dossier', () => {
    const text = words();
    for (const expected of [
      'Acord terapeutic',
      'Cabinet Individual de Psihologie Pop Ioana',
      'Ioana Pop',
      'Str. Lalelelor nr. 3, Cluj-Napoca',
      '0712 345 678',
      'cabinet@exemplu.ro',
      'RO12345678',
      'atestat 01234',
      'psihoterapie integrativă',
      'Lucrez în supervizare',
      'Ștefania Marin',
      'de două ori pe lună',
      '50 de minute',
      '250 RON',
      'Informare despre datele personale',
    ])
      expect(text).toContain(expected);
  });

  it('leaves out what the practice does not have and never prints an empty fee', () => {
    const text = words({ profile: PROFILE_DEFAULTS, client: { fee: 0, frequency: 'la_cerere' } });
    for (const label of ['CIF', 'Atestat', 'Lucrez în supervizare', '0 RON'])
      expect(text).not.toContain(label);
    // Only the client's own line is left.
    expect(text.match(/^Email$/gm)).toHaveLength(1);
    expect(text).toContain('Tarif pe ședință');
    expect(text).toContain('la cerere');
  });

  it('prints the practice’s own wording', () => {
    const text = words({
      profile: { ...profile, agreementText: { fees: 'Plata se face lunar.', online: '' } },
    });
    expect(text).toContain('Plata se face lunar.');
    expect(text).not.toContain('Ședințele online');
  });

  it('has a line for everyone who signs', () => {
    const signers = (signer: AgreementPdfInput['signer']) =>
      words({ signer }).split('Am citit acordul')[1]?.split('\n').slice(1).join(' · ');
    expect(signers('client')).toMatch(/Clientul · .*Psihoterapeutul/);
    expect(signers('minor')).toMatch(
      /Părinte sau reprezentant legal · .*Părinte sau reprezentant legal · .*Copilul · .*Psihoterapeutul/,
    );
    expect(signers('couple')?.match(/Participant/g)).toHaveLength(2);
    expect(signers('family')?.match(/Participant/g)).toHaveLength(4);
  });

  it('builds a valid A4 PDF of three pages, with embedded fonts, whoever signs', async () => {
    for (const signer of ['client', 'minor', 'couple', 'family'] as const) {
      const blob = await buildAgreementPdf({ ...input, signer });
      const pdf = new TextDecoder('latin1').decode(await blob.arrayBuffer());
      expect(pdf.startsWith('%PDF-')).toBe(true);
      expect(pdf.match(/\/FontFile2/g)?.length).toBeGreaterThanOrEqual(2);
      // The signatures never stand alone on a page of their own.
      expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(3);
    }
  });

  it('draws every footer and the heads of the signature columns on the paper', async () => {
    const pages = (await pageCommands(await buildAgreementPdf(input))).map(placedTexts);
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      const footer = page.filter((text) => text.size === 8.5 && text.top > 780 && text.top < 842);
      expect(footer).toHaveLength(2);
      for (const text of page) expect(text.top).toBeGreaterThan(0);
    }
    // Name, signature and date, above the two signatures.
    const heads = pages[2]?.filter((text) => text.size === 8.5 && text.top < 780);
    expect(heads).toHaveLength(3);
  });
});
