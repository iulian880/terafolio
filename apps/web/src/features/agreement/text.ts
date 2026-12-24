import type { AgreementSigner, ClientFrequency, ProfileData } from '@terafolio/shared';

/**
 * Raised whenever an original text below changes in meaning, so that the therapist is asked to
 * read it again before the next agreement is prepared.
 */
export const AGREEMENT_VERSION = '2026-12-23';

export type AgreementPart = 'agreement' | 'data' | 'choices';
export interface AgreementSection {
  id: string;
  part: AgreementPart;
  title: string;
  body: string;
  /** Printed only for these signers; for everyone when it is missing. */
  only?: readonly AgreementSigner[];
}

/**
 * Written after the code of ethics of Romanian psychologists (decision 1/2018 of their college:
 * points 10–15, 22–29, 39–44, 110–114, 136–148) and art. 13 of the GDPR. It is a starting point,
 * not legal advice: the therapist adapts it once, in the settings, and has it checked.
 * The practice, the client, the frequency and the fee stand in a table above it.
 */
export const ORIGINAL: readonly AgreementSection[] = [
  {
    id: 'scope',
    part: 'agreement',
    title: 'Ce facem împreună',
    body: 'Psihoterapia este o colaborare. În primele ședințe înțelegem împreună ce vă aduce aici, stabilim obiectivele și felul în care lucrăm. Le revedem pe parcurs și le schimbăm când este nevoie. Folosesc discuția, exerciții, chestionare și teme între ședințe, potrivite formei de psihoterapie de mai sus. Mă puteți întreba oricând ce facem și de ce.',
  },
  {
    id: 'risks',
    part: 'agreement',
    title: 'Beneficii, riscuri și alternative',
    body: 'Psihoterapia poate ușura suferința, poate îmbunătăți relațiile și vă poate ajuta să vă înțelegeți mai bine. Nu pot garanta un rezultat. Pe parcurs pot apărea emoții neplăcute, amintiri dureroase sau tensiuni în relații; spuneți-mi când se întâmplă.\nExistă și alternative: altă formă de psihoterapie, un consult psihiatric, medicație, un grup de sprijin sau amânarea terapiei. Puteți cere oricând o a doua opinie.',
  },
  {
    id: 'minor',
    part: 'agreement',
    title: 'Când clientul este minor',
    only: ['minor'],
    body: 'Acordul îl semnează părinții sau reprezentantul legal, care declară că au dreptul să ia această decizie. Copilului îi explic pe înțelesul lui ce facem și îi cer și lui acordul. Cu părinții vorbesc despre obiective, despre cum merge terapia și despre orice pericol. Detaliile discuțiilor rămân între mine și copil, ca să poată vorbi deschis.',
  },
  {
    id: 'together',
    part: 'agreement',
    title: 'Când lucrăm în cuplu sau în familie',
    only: ['couple', 'family'],
    body: 'Clientul este cuplul sau familia, nu unul dintre participanți, și nu țin partea nimănui. Dacă cineva îmi spune separat un lucru important pentru terapie, îl încurajez să îl spună în ședință; nu promit că îl pot ține secret față de ceilalți. Informațiile despre terapie ies din cabinet numai cu acordul tuturor participanților, în afara excepțiilor de mai jos.',
  },
  {
    id: 'roles',
    part: 'agreement',
    title: 'Ce ne revine fiecăruia',
    body: 'Eu răspund de calitatea muncii mele, păstrez secretul profesional și respect Codul deontologic al profesiei de psiholog cu drept de liberă practică. Dumneavoastră veniți la ședințele stabilite și îmi spuneți ce contează pentru terapie: diagnostice, tratamente, alte terapii în curs, schimbări importante.',
  },
  {
    id: 'sessions',
    part: 'agreement',
    title: 'Programări și anulări',
    body: 'Dacă nu puteți ajunge, anunțați-mă cu cel puțin 24 de ore înainte. Ședința anulată mai târziu sau la care nu veniți se plătește, cu excepția urgențelor. Dacă eu nu pot ajunge, vă anunț cât mai repede și găsim alt loc în program. Dacă lipsesc o perioadă mai lungă, vă propun un coleg cu care puteți continua.',
  },
  {
    id: 'fees',
    part: 'agreement',
    title: 'Plata',
    body: 'Tariful de mai sus se plătește în ziua ședinței și primiți document fiscal. Dacă tariful se schimbă, vă anunț cu cel puțin 30 de zile înainte, iar schimbarea privește numai ședințele următoare.',
  },
  {
    id: 'confidentiality',
    part: 'agreement',
    title: 'Confidențialitatea și limitele ei',
    body: 'Tot ce discutăm rămâne confidențial, fără limită de timp, la fel și faptul că veniți la terapie. Vorbesc cu altcineva despre dumneavoastră numai dacă sunteți de acord. Există excepții, când legea îmi cere sau îmi permite să spun strict ce este necesar:\n• un pericol grav pentru viața sau siguranța dumneavoastră ori a altcuiva;\n• suspiciunea că un copil este abuzat sau neglijat;\n• cererea unei instanțe sau a altei autorități, în condițiile legii.\nCând se poate, vă anunț înainte.',
  },
  {
    id: 'supervision',
    part: 'agreement',
    title: 'Consultarea cu alți specialiști',
    body: 'Ca să lucrez bine, pot discuta situația cu un supervizor sau cu colegi, fără nume și fără detalii care v-ar putea identifica. Cu medicul sau cu alt specialist care vă ajută vorbesc numai cu acordul dumneavoastră.',
  },
  {
    id: 'contact',
    part: 'agreement',
    title: 'Între ședințe și în urgențe',
    body: 'Telefonul și mesajele le folosim pentru programări și lucruri practice. Nu sunt la fel de sigure ca o discuție în cabinet, așa că vă rog să nu scrieți acolo lucruri intime. Nu pot răspunde permanent și nu ofer servicii de urgență.\nDacă sunteți în pericol sau vă gândiți să vă faceți rău, sunați la 112 ori mergeți la cea mai apropiată unitate de primiri urgențe. Nu așteptați răspunsul meu.',
  },
  {
    id: 'online',
    part: 'agreement',
    title: 'Ședințele online',
    body: 'Când lucrăm online, alegeți un loc în care nu vă aude nimeni și spuneți-mi la început unde vă aflați, ca să pot cere ajutor dacă este nevoie. Nicio legătură la distanță nu este complet lipsită de riscuri. Dacă se întrerupe, vă sun la telefonul de mai sus.',
  },
  {
    id: 'recording',
    part: 'agreement',
    title: 'Înregistrări și alte persoane',
    body: 'Nu înregistrez ședințele. Pentru o înregistrare, de exemplu pentru supervizare, v-aș cere separat acordul scris. Vă rog să nu înregistrați nici dumneavoastră fără să stabilim asta împreună. Alte persoane, cum ar fi un interpret sau cineva din familie, participă numai cu acordul dumneavoastră și al meu.',
  },
  {
    id: 'ending',
    part: 'agreement',
    title: 'Cum ne oprim',
    body: 'Participați de bunăvoie. Puteți refuza o întrebare, un exercițiu sau o metodă și puteți opri terapia oricând, fără explicații și fără consecințe. Vă propun să avem totuși o ședință de încheiere. Pot propune și eu să ne oprim, dacă terapia nu vă mai ajută sau aveți nevoie de alt specialist; vă explic de ce și vă spun unde puteți continua.',
  },
  {
    id: 'validity',
    part: 'agreement',
    title: 'Cât timp este valabil acordul',
    body: 'De la semnare până la încheierea terapiei. Îl puteți retrage oricând, spunându-mi sau în scris. Schimbările importante le trecem în scris și le semnăm din nou.',
  },
  { id: 'extra', part: 'agreement', title: 'Alte înțelegeri', body: '' },
  {
    id: 'controller',
    part: 'data',
    title: 'Cine răspunde de date',
    body: 'Operatorul datelor este cabinetul de la începutul documentului. Pentru orice întrebare sau cerere despre date, folosiți datele de contact de acolo.',
  },
  {
    id: 'data',
    part: 'data',
    title: 'Ce date folosesc',
    body: 'Datele de contact, programările, plățile și ce aflu în terapie: istoricul personal și familial, date despre sănătate, răspunsuri la chestionare, notițele mele. Cer numai ce este necesar. Fără ele nu pot lucra cu dumneavoastră; restul este alegerea dumneavoastră.',
  },
  {
    id: 'purposes',
    part: 'data',
    title: 'De ce și pe ce temei',
    body: '• pentru terapie: contractul dintre noi și îngrijirea oferită de un profesionist obligat la secret profesional (art. 6 alin. (1) lit. b) și art. 9 alin. (2) lit. h) și alin. (3) din GDPR);\n• pentru facturi și evidențele obligatorii: legea (art. 6 alin. (1) lit. c));\n• pentru apărarea unui drept în fața unei autorități, dacă este cazul: interesul meu legitim (art. 6 alin. (1) lit. f) și art. 9 alin. (2) lit. f));\n• pentru mementouri și portalul online: acordul dat separat, mai jos (art. 6 alin. (1) lit. a) și art. 9 alin. (2) lit. a)).',
  },
  {
    id: 'recipients',
    part: 'data',
    title: 'Cine mai are acces',
    body: 'Nu vând și nu public datele. Contabilul vede numai datele de pe facturi. Dosarul electronic este criptat pe dispozitivul meu: furnizorul aplicației îl găzduiește în România, dar nu îl poate citi. Autoritățile primesc date numai când legea o cere. Mementourile trec prin serviciul ales, de exemplu WhatsApp, iar portalul, prin furnizori de internet. În calendarul Google sau Apple, dacă îl folosesc, apar numai ora, durata și un cod, fără nume. Aceștia pot prelucra unele date și în afara Spațiului Economic European, cu garanțiile cerute de GDPR.',
  },
  {
    id: 'retention',
    part: 'data',
    title: 'Cum și cât timp le păstrez',
    body: 'Dosarul se păstrează cel puțin 10 ani de la încheierea terapiei, cum cere Codul deontologic, apoi se distruge în siguranță. Documentele contabile se păstrează cât cere legea. Hârtiile stau într-un loc încuiat.',
  },
  {
    id: 'rights',
    part: 'data',
    title: 'Ce drepturi aveți',
    body: 'Puteți cere o copie a datelor, corectarea sau ștergerea lor, limitarea folosirii, transferul lor către altcineva și vă puteți opune folosirii lor. Vă răspund în cel mult o lună. Nu pot șterge dosarul cât timp am obligația să îl păstrez. Acordurile date separat le puteți retrage oricând; ce s-a făcut până atunci rămâne valabil. Nu iau decizii automate pe baza datelor.\nDacă nu sunteți de acord cu felul în care vă folosesc datele, puteți face plângere la Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal, B-dul G-ral Gheorghe Magheru nr. 28-30, sector 1, București, www.dataprotection.ro.',
  },
  {
    id: 'reminders',
    part: 'choices',
    title: 'Mementouri',
    body: 'Primesc mementouri pentru ședințe prin WhatsApp, SMS sau email.',
  },
  {
    id: 'portal',
    part: 'choices',
    title: 'Portalul online',
    body: 'Folosesc portalul online al cabinetului: programări, mesaje, fișe de lucru și chestionare.',
  },
  {
    id: 'emergency',
    part: 'choices',
    title: 'Persoana de contact',
    only: ['client'],
    body: 'Dacă viața sau siguranța mea este în pericol, puteți suna persoana de mai jos.',
  },
];

/** Said plainly: „bilunar” may also mean every other month. */
export const FREQUENCY: Record<ClientFrequency, string> = {
  saptamanal: 'o dată pe săptămână',
  bilunar: 'de două ori pe lună',
  lunar: 'o dată pe lună',
  la_cerere: 'la cerere',
};

type Custom = ProfileData['agreementText'];

/** What is printed for this signer: the practice's own wording first, emptied sections left out. */
export function agreementSections(
  profile: Pick<ProfileData, 'agreementText'>,
  signer: AgreementSigner,
): AgreementSection[] {
  return ORIGINAL.filter((section) => !section.only || section.only.includes(signer))
    .map((section) => ({ ...section, body: profile.agreementText?.[section.id] ?? section.body }))
    .filter((section) => section.body.trim());
}

/** Only the differences are stored: an untouched section follows the original text of the app. */
export function changeSection(custom: Custom, id: string, body: string): NonNullable<Custom> {
  const others = Object.entries(custom ?? {}).filter(([key]) => key !== id);
  const same = ORIGINAL.some((section) => section.id === id && section.body === body);
  return Object.fromEntries(same ? others : [...others, [id, body]]);
}
