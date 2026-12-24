import { PROFILE_DEFAULTS, type AgreementSigner, type ProfileData } from '@terafolio/shared';
import { describe, expect, it } from 'vitest';
import { agreementSections, changeSection, ORIGINAL } from './text';

const printed = (signer: AgreementSigner, patch: Partial<ProfileData> = {}) =>
  agreementSections({ ...PROFILE_DEFAULTS, ...patch }, signer);
const words = (signer: AgreementSigner) =>
  printed(signer)
    .map((section) => section.title + '\n' + section.body)
    .join('\n');

describe('the original text of the agreement', () => {
  it.each([
    // Codul deontologic al profesiei de psiholog, pct. 12, 24, 39, 114, 136, 139 și 148.
    ['scopul, natura și metodele', /stabilim obiectivele[^]*chestionare/],
    ['beneficiile și riscurile', /Nu pot garanta un rezultat[^]*emoții neplăcute/],
    ['alternativele și a doua opinie', /alternative:[^]*a doua opinie/],
    ['ce îi revine fiecăruia', /Eu răspund de[^]*Dumneavoastră veniți/],
    ['anularea și lipsa terapeutului', /24 de ore înainte[^]*un coleg cu care puteți continua/],
    ['schimbarea tarifului', /tariful se schimbă, vă anunț/],
    ['limitele confidențialității', /excepții[^]*pericol grav[^]*copil[^]*instanțe/],
    ['consultarea cu colegii', /supervizor sau cu colegi, fără nume/],
    ['riscurile comunicării electronice', /mesajele[^]*Nu sunt la fel de sigure/],
    ['urgențele', /sunați la 112/],
    ['înregistrările și alte persoane', /Nu înregistrez[^]*acordul scris[^]*interpret/],
    ['refuzul și retragerea', /opri terapia oricând, fără explicații și fără consecințe/],
    ['încheierea propusă de terapeut', /nu vă mai ajută/],
    ['valabilitatea și retragerea acordului', /până la încheierea terapiei[^]*retrage oricând/],
    // Regulamentul (UE) 2016/679, art. 13.
    ['operatorul', /Operatorul datelor este cabinetul/],
    ['ce date și de ce sunt necesare', /date despre sănătate[^]*Fără ele nu pot lucra/],
    ['temeiul terapiei', /art\. 6 alin\. \(1\) lit\. b\) și art\. 9 alin\. \(2\) lit\. h\)/],
    ['temeiul facturilor', /art\. 6 alin\. \(1\) lit\. c\)/],
    ['interesul legitim', /interesul meu legitim/],
    ['destinatarii', /Contabilul[^]*nu îl poate citi[^]*Autoritățile/],
    ['calendarul extern', /calendarul Google sau Apple[^]*numai ora, durata și un cod, fără nume/],
    ['transferurile', /Spațiului Economic European/],
    ['durata păstrării', /cel puțin 10 ani de la încheierea terapiei/],
    ['drepturile', /copie[^]*corectarea[^]*ștergerea[^]*limitarea[^]*transferul[^]*opune/],
    ['plângerea', /Autoritatea Națională de Supraveghere[^]*dataprotection\.ro/],
    ['deciziile automate', /Nu iau decizii automate/],
  ])('covers %s', (_, required) => {
    expect(words('client')).toMatch(required);
  });

  it('speaks about minors and couples only when it is about them', () => {
    const minor = /părinții sau reprezentantul legal[^]*Copilului îi explic/;
    const together = /cuplul sau familia, nu unul dintre participanți/;
    expect(words('minor')).toMatch(minor);
    expect(words('couple')).toMatch(together);
    expect(words('family')).toMatch(together);
    expect(words('client')).not.toMatch(minor);
    expect(words('client')).not.toMatch(together);
    expect(words('minor')).not.toMatch(together);
  });

  it('never asks for one consent to everything: the optional ones are separate', () => {
    const choices = printed('client').filter((section) => section.part === 'choices');
    expect(choices.map((section) => section.id)).toEqual(['reminders', 'portal', 'emergency']);
    // Parents and partners are there already.
    for (const signer of ['minor', 'couple', 'family'] as const)
      expect(printed(signer).some((section) => section.id === 'emergency')).toBe(false);
  });
});

describe('the practice’s own wording', () => {
  const body = (id: string) => ORIGINAL.find((section) => section.id === id)?.body;

  it('replaces a section, leaves out an emptied one and prints an added one', () => {
    const sections = printed('client', {
      agreementText: { fees: 'Plata se face lunar.', online: ' ', extra: 'Ne vedem și sâmbăta.' },
    });
    const text = (id: string) => sections.find((section) => section.id === id)?.body;
    expect(text('fees')).toBe('Plata se face lunar.');
    expect(text('online')).toBeUndefined();
    expect(text('extra')).toBe('Ne vedem și sâmbăta.');
    expect(printed('client').some((section) => section.id === 'extra')).toBe(false);
  });

  it('stores only what differs, so later corrections reach every untouched section', () => {
    const once = changeSection(undefined, 'fees', 'Plata se face lunar.');
    expect(once).toEqual({ fees: 'Plata se face lunar.' });
    const both = changeSection(once, 'online', '');
    expect(both).toEqual({ fees: 'Plata se face lunar.', online: '' });
    expect(changeSection(both, 'fees', body('fees') ?? '')).toEqual({ online: '' });
    expect(once).toEqual({ fees: 'Plata se face lunar.' });
  });
});
