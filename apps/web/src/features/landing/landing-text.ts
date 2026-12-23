/**
 * Copy for the landing page. It lives here, not in `text/ro.ts`, so it ships in the landing
 * chunk only. Security claims must stay within the spec's verified list (design §6); nothing
 * about pricing after the beta.
 */
export type BinderId = 'protocol' | 'programari' | 'plati' | 'scale' | 'supervizare' | 'securitate';

export const BINDERS: readonly { id: BinderId; spine: string; title: string; body: string }[] = [
  {
    id: 'protocol',
    spine: 'Protocol ACCPI',
    title: 'Protocolul ședinței, în cinci casete',
    body: 'Completezi protocolul ACCPI între ședințe, pe telefon sau pe calculator. La final îl ai ca PDF A4, gata de tipărit.',
  },
  {
    id: 'programari',
    spine: 'Programări',
    title: 'Săptămâna ta, dintr-o privire',
    body: 'Programări pe zi, săptămână și lună, inclusiv cele care se repetă. Le poți trimite în calendarul telefonului, fără numele clienților.',
  },
  {
    id: 'plati',
    spine: 'Plăți',
    title: 'Știi mereu ce s-a încasat',
    body: 'Marchezi plata direct pe ședință și vezi sumarul fiecărei luni. Pentru contabil, exporți totul într-un fișier CSV.',
  },
  {
    id: 'scale',
    spine: 'Scale clinice',
    title: 'Evoluția, în cifre',
    body: 'PHQ-9, GAD-7, WHO-5, CORE-10, YP-CORE și nivelul de stres de la 1 la 10, completate în aplicație, cu scorul calculat și istoricul fiecărui client.',
  },
  {
    id: 'supervizare',
    spine: 'Supervizare',
    title: 'Cazul, pregătit pentru supervizare',
    body: 'Aduni într-un singur loc ce vrei să discuți despre un caz și îl exporți ca PDF pentru întâlnirea de supervizare.',
  },
  {
    id: 'securitate',
    spine: 'Securitate',
    title: 'Doar tu poți citi ce scrii',
    body: 'Dosarele se criptează pe dispozitivul tău înainte să plece spre server, iar serverul nu le poate citi. Știe emailul contului și câteva date despre folosirea lui.',
  },
];

export const LANDING = {
  login: 'Am deja cont',
  headlineLead: 'Tot cabinetul tău,',
  headlineRestKeep: 'într-un',
  headlineRest: ' loc sigur și accesibil de oriunde.',
  lead: 'Protocolul ACCPI, programările, plățile, scalele clinice și supervizarea, pe telefon între ședințe și pe calculator la birou. Chiar și fără internet.',
  cta: 'Creează cont gratuit',
  protectLink: 'Vezi cum îți protejează datele',
  beta: 'Gratuit cât timp aplicația e în beta.',
  guarantees: [
    {
      lead: 'Criptat pe dispozitivul tău.',
      rest: 'Serverul nu poate citi dosarele.',
    },
    { lead: 'Numele este opțional.', rest: 'Fiecare dosar are un cod și un număr.' },
  ],
  author: 'Construit de Iulian Petcu, dezvoltator, pentru psihoterapeuții din România.',
  shelfTitle: 'Trage un dosar de pe raft',
  shelfHint: 'Șase dosare, o singură aplicație.',
  shelfLabel: 'Dosarele aplicației',
  features: {
    title: 'Mai puțin timp pe hârtii, mai mult pentru clienți',
    intro:
      'Tot ce ține de cabinet, sincronizat pe telefon și pe calculator. Cu un PIN local poți deschide dosarele și fără internet.',
    contentsLabel: 'Cuprinsul dosarelor',
    contents: [
      {
        id: 'protocol',
        body: 'Cele cinci casete ale protocolului, completate în câteva minute și exportate ca PDF A4.',
      },
      {
        id: 'programari',
        body: 'Calendar cu ședințe care se repetă și export în calendarul telefonului.',
      },
      {
        id: 'plati',
        body: 'Plata marcată pe ședință, sumarul lunii și fișier CSV pentru contabil.',
      },
      {
        id: 'scale',
        body: 'Cinci chestionare, de la PHQ-9 la YP-CORE, și stres de la 1 la 10, cu scorul calculat și evoluția în timp.',
      },
      { id: 'supervizare', body: 'Rezumatul cazului, pregătit și exportat ca PDF.' },
      { id: 'securitate', body: 'Criptare pe dispozitiv: serverul nu poate citi ce scrii.' },
    ],
  },
  protection: {
    title: 'Ce scrii în cabinet rămâne al tău',
    intro:
      'Terafolio e construit astfel încât nici serverul pe care stau dosarele să nu le poată citi.',
    facts: [
      {
        title: 'Criptare pe dispozitiv',
        body: 'Dosarele, programările, plățile și documentele se criptează pe telefonul sau calculatorul tău (AES-256) înainte să ajungă la server.',
      },
      {
        title: 'Serverul nu poate citi dosarele',
        body: 'Le păstrează doar criptate. Știe emailul contului și câteva date despre folosirea lui, pe care aplicația ți le arată.',
      },
      {
        title: 'Poți lucra doar cu un cod',
        body: 'Dacă adaugi un nume, acesta se criptează împreună cu restul dosarului.',
      },
      {
        title: 'Autentificare în doi pași',
        body: 'Poți adăuga un cod din aplicația de autentificare la crearea contului sau mai târziu, din setări.',
      },
      {
        title: 'Merge și fără internet',
        body: 'Setează un PIN pe dispozitiv ca să poți debloca dosarele și fără internet.',
      },
      {
        title: 'Backup criptat',
        body: 'Oricând vrei, descarci un backup al tuturor datelor, protejat cu o parolă aleasă de tine.',
      },
    ],
  },
  free: {
    title: 'De ce e gratuit',
    body: 'Terafolio e în beta: îl construim împreună cu primii psihoterapeuți care îl folosesc. Cât timp e în beta, e gratuit.',
  },
  closing: {
    title: 'Deschide-ți primul dosar',
    body: 'Confirmă adresa de email și salvează kitul de recuperare. Autentificarea în doi pași și PIN-ul sunt opționale.',
  },
  footer: 'Terafolio · versiune beta',
} as const;
