import { argon2Sync, createCipheriv, createHash, randomBytes } from 'node:crypto';
import type {
  AgreementSigner,
  AppointmentData,
  ClientData,
  EntityDataMap,
  EntityKind,
  ReceiptData,
  ScaleKind,
  SessionData,
} from '../../../../packages/shared/src/index';

/**
 * An invented practice for the pictures of the README. It is written as a backup file, so the app
 * takes it in the way it takes anyone's: through Settings, with every value checked.
 *
 * The people, the notes, the scores and the amounts are made up.
 */

/** A Wednesday morning, 22 minutes before the next session. */
export const DEMO_NOW = new Date('2026-12-16T10:38:00+02:00');
export const TODAY = '2026-12-16';
export const DEMO_PASSWORD = 'practica-de-proba-2026';
export const PROFILE_ID = '00000000-0000-7000-8000-000000000001';

/** The same name gives the same id every time, so two runs draw the same pictures. */
export function demoId(name: string) {
  const h = createHash('sha256')
    .update('terafolio-demo/' + name)
    .digest('hex');
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    '7' + h.slice(13, 16),
    '8' + h.slice(17, 20),
    h.slice(20, 32),
  ].join('-');
}
const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso + 'T12:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

interface Person {
  code: string;
  name: string;
  /** The day of the first session. The weekday and the hour stay the same. */
  since: string;
  at: string;
  /** Weeks between two sessions. */
  every?: 2;
  minutes?: number;
  fee?: number;
  until?: string;
  signer?: AgreementSigner;
  data?: Partial<ClientData>;
}

/** In the order they came, which is also the order of their numbers. */
const PEOPLE: readonly Person[] = [
  { code: 'MR', name: 'Mihai Radu', since: '2026-01-12', at: '10:00' },
  {
    code: 'MS',
    name: 'Maria Stan',
    since: '2026-01-20',
    at: '11:00',
    every: 2,
    fee: 200,
    until: '2026-11-10',
    data: { status: 'pauza' },
  },
  {
    code: 'RM',
    name: 'Rareș Matei',
    since: '2026-02-06',
    at: '14:00',
    until: '2026-10-30',
    data: { status: 'incheiat' },
  },
  { code: 'SD', name: 'Ștefania Dumitrescu', since: '2026-03-04', at: '09:00' },
  { code: 'AI', name: 'Andrei Ionescu', since: '2026-04-15', at: '13:00' },
  { code: 'IM', name: 'Ilinca Mureșan', since: '2026-05-13', at: '16:00' },
  {
    code: 'AS',
    name: 'Ana Stoica',
    since: '2026-07-01',
    at: '11:00',
    data: {
      pinned: true,
      age: 34,
      reason: 'Îngrijorare continuă legată de serviciu și treziri în fiecare noapte.',
      notes:
        'Preferă ședințele dimineața.\nA mai făcut terapie în 2022, opt ședințe, cu rezultate bune.\nÎntre ședințe ține jurnalul de somn, pe hârtie.',
      planGoals:
        'Somn fără treziri cel puțin cinci nopți pe săptămână.\nSă încheie ziua de lucru fără verificări repetate.',
      planApproach: 'Terapie cognitiv-comportamentală, ședințe săptămânale.',
      planEvolution: 'GAD-7 a scăzut de la 15 la 5 în cinci luni și jumătate.',
      planFollowUp: 'Ce a observat după seara fără a doua verificare. Jurnalul de somn.',
    },
  },
  { code: 'DM', name: 'Daniel Marin', since: '2026-07-02', at: '12:00', every: 2 },
  {
    code: 'EV',
    name: 'Elena Vasile',
    since: '2026-07-14',
    at: '15:00',
    data: { supervision: true },
  },
  { code: 'VE', name: 'Vlad Ene', since: '2026-08-04', at: '17:00', fee: 200 },
  { code: 'DP', name: 'Daria Petrescu', since: '2026-09-10', at: '15:00', signer: 'minor' },
  { code: 'IP', name: 'Irina Pavel', since: '2026-09-21', at: '17:00' },
  {
    code: 'LC',
    name: 'Luca și Carmen',
    since: '2026-10-06',
    at: '19:00',
    minutes: 80,
    fee: 350,
    signer: 'couple',
  },
  { code: 'PN', name: 'Paul Nistor', since: '2026-10-09', at: '10:00', every: 2 },
  { code: 'TG', name: 'Teodora Gavrilă', since: '2026-10-23', at: '12:00' },
  { code: 'SV', name: 'Sorin Vlad', since: '2026-11-05', at: '10:00' },
];

type Answers = Pick<SessionData, 'q1' | 'q2' | 'q3' | 'q4' | 'q5'>;
/** The answers of an ordinary session. They fit anyone, because each dossier takes them in turn. */
const NOTES: readonly Answers[] = [
  {
    q1: 'Vine cu mai multă energie și cu o situație concretă pe care vrea să o lucreze.',
    q2: 'Evitarea conflictului costă mult: spune „da”, apoi se retrage.',
    q3: 'Am exersat cum poate cere timp de gândire înainte de a accepta o sarcină.',
    q4: 'Joc de rol, întrebări circulare, rezumat la final.',
    q5: 'De observat până data viitoare: o situație în care spune „mă gândesc și revin”.',
  },
  {
    q1: 'Săptămână echilibrată. Somn bun, o singură zi mai grea.',
    q2: 'Nevoia de control apare mai ales în relația cu familia.',
    q3: 'Am lucrat cu harta relațiilor și cu limitele din fiecare.',
    q4: 'Reflectare, genogramă, validare.',
    q5: 'Temă: o conversație scurtă în familie, fără sfaturi.',
  },
  {
    q1: 'Dispoziție scăzută la început, mai bună spre final.',
    q2: 'Doliul revine în preajma zilelor de familie.',
    q3: 'Am dat loc amintirilor și am căutat un ritual potrivit.',
    q4: 'Ascultare empatică, psihoeducație despre doliu.',
    q5: 'Urmăresc somnul și sprijinul din jur.',
  },
  {
    q1: 'Mai multă liniște, vorbește mai ușor despre emoții.',
    q2: 'Se conturează diferența dintre vină și responsabilitate.',
    q3: 'Am recitit scrisoarea neterminată și am completat-o împreună.',
    q4: 'Scaunul gol, conectare cu emoția primară.',
    q5: 'Rămâne de văzut ce alege să spună mai departe.',
  },
  {
    q1: 'Un episod de panică marți, mai slab decât cele de dinainte.',
    q2: 'Semnele din corp sunt citite ca pericol.',
    q3: 'Am exersat respirația lentă și am refăcut ierarhia expunerilor.',
    q4: 'Expunere interoceptivă, restructurare cognitivă.',
    q5: 'Continuă expunerea la pasul doi, cu un jurnal scurt.',
  },
];
/** The last sessions of the dossier that is opened in the pictures, the newest first. */
export const ANA: readonly Answers[] = [
  {
    q1: 'Vine odihnită. A dormit bine cinci nopți din șapte, iar prezentarea de luni a mers bine.',
    q2: 'Îngrijorarea apare când lasă ceva neterminat la serviciu. Se conturează regula „dacă nu verific, ceva merge prost”.',
    q3: 'Am urmărit lanțul situație, gând, emoție pentru seara de marți. Am pregătit un experiment: o seară în care pleacă de la birou fără a doua verificare.',
    q4: 'Descoperire ghidată, restructurare cognitivă, plan de experiment comportamental. La final, un exercițiu scurt de respirație.',
    q5: 'Rămân cu încrederea ei că poate tolera incertitudinea. Urmăresc ce observă după experiment și cât de des mai cere reasigurare.',
  },
  {
    q1: 'Obosită după o săptămână plină, dar mulțumită că a cerut ajutor la timp.',
    q2: 'Cere greu ajutor, pentru că îl confundă cu un eșec.',
    q3: 'Am comparat dovezile pentru și împotriva gândului „trebuie să mă descurc singură”.',
    q4: 'Tabel de dovezi, întrebări socratice, rezumat împreună.',
    q5: 'Temă: o cerere mică de ajutor în fiecare zi, notată în jurnal.',
  },
];

interface Visit {
  person: Person;
  date: string;
  outcome: 'held' | 'cancelled' | 'missed';
}
/** Two weeks of holiday. */
const away = (date: string) => date >= '2026-08-24' && date <= '2026-09-06';
/** Every planned session until now, with a cancelled or a missed one now and then. */
function visitsOf(person: Person): Visit[] {
  const out: Visit[] = [];
  const last = person.until ?? TODAY;
  for (let date = person.since; date <= last; date = addDays(date, (person.every ?? 1) * 7)) {
    if (away(date) || (date === TODAY && person.at > '10:00')) continue;
    const turn = out.length + person.name.length;
    const recent = date > addDays(TODAY, -14);
    out.push({
      person,
      date,
      outcome: recent || !out.length || turn % 13 ? 'held' : turn % 3 ? 'cancelled' : 'missed',
    });
  }
  return out;
}

/** An exception in a series carries the clock of the change that made it. */
const STAMP = '000000000000000:000000:demo';

const PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n' +
  'trailer<</Root 1 0 R>>\n%%EOF\n';

const ISSUER: ReceiptData['issuer'] = {
  name: 'Cabinet individual de psihologie Ioana Pop',
  taxId: '00000000',
  address: 'Str. Exemplului nr. 1, Cluj-Napoca',
  licence: '',
  cashier: 'Ioana Pop',
};

export function demoPractice() {
  const records: object[] = [];
  const blobs: { id: string; mime: string; data: string }[] = [];
  const add = <K extends EntityKind>(kind: K, id: string, data: EntityDataMap[K]) =>
    records.push({
      kind,
      id,
      data,
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: DEMO_NOW.getTime(),
      updatedAt: DEMO_NOW.getTime(),
    });
  const clientId = (code: string) => demoId('client/' + code);
  const appointmentId = (code: string) => demoId('appointment/' + code);
  const sessionId = ({ person, date }: Visit) => demoId('session/' + person.code + '/' + date);

  PEOPLE.forEach((person, index) => {
    const {
      code,
      name,
      since,
      at,
      every,
      minutes = 50,
      fee = 250,
      until,
      signer = 'client',
    } = person;
    const step = (every ?? 1) * 7;
    add('client', clientId(code), {
      number: index + 1,
      numberProvisional: false,
      code,
      displayName: name,
      status: 'activ',
      pinned: false,
      age: signer === 'minor' ? 15 : null,
      startDate: since,
      fee,
      frequency: every ? 'bilunar' : 'saptamanal',
      reason: '',
      notes: '',
      planGoals: '',
      planApproach: '',
      planEvolution: '',
      planFollowUp: '',
      supervision: false,
      agreement: { signer, signedOn: since },
      ...person.data,
    });

    const overrides: AppointmentData['overrides'] = {};
    for (const visit of visitsOf(person))
      overrides[visit.date] =
        visit.outcome === 'held'
          ? { status: 'efectuata', sessionId: sessionId(visit), hlc: STAMP }
          : { status: visit.outcome === 'missed' ? 'neprezentare' : 'anulata', hlc: STAMP };
    for (let date = since; date <= addDays(TODAY, 2); date = addDays(date, step)) {
      if (away(date)) overrides[date] = { deleted: true, hlc: STAMP };
      // Almost everyone who comes later this week has already said so.
      else if (!overrides[date] && code !== 'IM')
        overrides[date] = { status: 'confirmata', hlc: STAMP };
    }
    add('appointment', appointmentId(code), {
      clientId: clientId(code),
      date: since,
      startTime: at,
      tz: 'Europe/Bucharest',
      durationMin: minutes,
      status: 'programata',
      note: '',
      series: { freq: every ? 'biweekly' : 'weekly', until: until ?? null, count: null },
      overrides,
      sessionId: null,
    });
  });

  const held = PEOPLE.flatMap(visitsOf)
    .filter(({ outcome }) => outcome === 'held')
    .sort((a, b) => (a.date + a.person.at).localeCompare(b.date + b.person.at));
  let receipt = 0;
  held.forEach((visit, index) => {
    const { person, date } = visit;
    const { code, minutes = 50, fee = 250 } = person;
    const number = PEOPLE.indexOf(person) + 1;
    const own = held.filter((v) => v.person.code === code);
    const sessionNo = own.findIndex((v) => v.date === date) + 1;
    const fromEnd = own.length - sessionNo;
    // Two forms are still open, and two people owe their last session.
    const draft = ['SD', 'IP'].includes(code) && fromEnd === 0;
    const unpaid = draft || (['EV', 'VE'].includes(code) && fromEnd === 0);
    const method = (['card', 'cash', 'transfer'] as const)[(sessionNo + number) % 3] ?? 'card';
    const answers = (code === 'AS' && ANA[fromEnd]) || NOTES[(sessionNo + number) % NOTES.length];
    if (!answers) throw Error('No notes for ' + code);
    add('session', sessionId(visit), {
      clientId: clientId(code),
      protocolNo: index + 1,
      protocolProvisional: false,
      sessionNo,
      date,
      durationMin: minutes,
      therapistName: 'Ioana Pop',
      clientLabel: '#' + String(number).padStart(3, '0') + ' · ' + code,
      ...answers,
      ...(draft && { q4: '', q5: '' }),
      status: draft ? 'in_lucru' : 'finalizata',
      finalizedAt: draft ? null : Date.parse(date + 'T' + person.at + ':00Z'),
      editedAfterFinalizeAt: null,
      revisions: [],
      supervision: code === 'EV' && fromEnd < 3,
      paymentStatus: unpaid ? 'neplatita' : 'platita',
      paymentMethod: unpaid ? null : method,
      paymentAmount: fee,
      appointmentId: appointmentId(code),
    });
    if (!unpaid && method === 'cash' && date >= '2026-11-01')
      add('receipt', demoId('receipt/' + ++receipt), {
        series: 'CP',
        number: receipt,
        date,
        amount: fee,
        payer: person.name,
        purpose: 'Ședință de psihoterapie din ' + date.split('-').reverse().join('.'),
        issuer: ISSUER,
        clientId: clientId(code),
        sessionId: sessionId(visit),
        cancelledOn: null,
      });
  });

  /** The same two questionnaires, about once a month. */
  const measured: [string, number[], number[]][] = [
    ['2026-07-01', [3, 3, 3, 2, 1, 1, 2], [2, 2, 3, 2, 1, 1, 2, 0, 0]],
    ['2026-07-29', [2, 3, 3, 2, 1, 1, 1], [2, 1, 3, 2, 1, 1, 1, 0, 0]],
    ['2026-09-09', [2, 2, 2, 2, 1, 1, 1], [1, 1, 2, 2, 1, 1, 1, 0, 0]],
    ['2026-10-07', [2, 1, 2, 1, 1, 1, 1], [1, 1, 2, 1, 1, 1, 1, 0, 0]],
    ['2026-11-04', [1, 1, 2, 1, 0, 1, 1], [1, 1, 1, 1, 0, 1, 1, 0, 0]],
    ['2026-12-09', [1, 1, 1, 1, 0, 1, 0], [0, 1, 1, 1, 0, 1, 0, 0, 0]],
  ];
  const scale = (kind: ScaleKind, date: string, answers: number[]) =>
    add('scale', demoId('scale/' + kind + '/' + date), {
      clientId: clientId('AS'),
      sessionId: null,
      scale: kind,
      answers,
      score: answers.reduce((a, b) => a + b, 0),
      difficulty: kind === 'phq9' ? 1 : null,
      date,
    });
  for (const [date, gad7, phq9] of measured) {
    scale('gad7', date, gad7);
    scale('phq9', date, phq9);
  }

  for (const [name, size] of [
    ['Acord terapeutic semnat.pdf', 184_320],
    ['Bilet de trimitere.pdf', 96_256],
  ] as const) {
    const blobId = demoId('blob/' + name);
    add('document', demoId('document/' + name), {
      clientId: clientId('AS'),
      name,
      mime: 'application/pdf',
      size,
      blobId,
    });
    blobs.push({
      id: blobId,
      mime: 'application/pdf',
      data: Buffer.from(PDF).toString('base64url'),
    });
  }

  add('profile', PROFILE_ID, {
    therapistName: 'Ioana Pop',
    practiceName: 'Cabinet Pânza',
    therapyForm: 'psihoterapie cognitiv-comportamentală',
    receiptSeries: 'CP',
    autoLockMin: 10,
    theme: 'system',
    defaultDurationMin: 50,
    defaultFee: 250,
    calendar: {
      days: [0, 1, 2, 3, 4, 5, 6].map((d) =>
        d < 4
          ? { start: '09:00', end: '20:30' }
          : d === 4
            ? { start: '09:00', end: '15:00' }
            : null,
      ),
      bufferMin: 10,
    },
    materials: [
      {
        id: demoId('material/somn'),
        title: 'Jurnal de somn',
        body: 'La ce oră te-ai culcat?\nDe câte ori te-ai trezit?\nCum te simți dimineața, de la 1 la 10?',
      },
      {
        id: demoId('material/ganduri'),
        title: 'Situație, gând, emoție',
        body: 'Ce s-a întâmplat?\nCe ți-a trecut prin minte?\nCe ai simțit și cât de puternic?',
      },
    ],
    lastBackupAt: '2026-12-14T18:20:00.000Z',
  });

  return { exportedAt: DEMO_NOW.toISOString(), records, blobs };
}

/** The practice as an encrypted backup file, in the format described in packages/shared. */
export function demoBackup() {
  const kdf = { alg: 'argon2id', m: 65536, t: 3, p: 1 };
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = argon2Sync('argon2id', {
    message: DEMO_PASSWORD,
    nonce: salt,
    parallelism: kdf.p,
    memory: kdf.m,
    passes: kdf.t,
    tagLength: 32,
  });
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from('terafolio-backup/v1'));
  const ct = Buffer.concat([
    cipher.update(JSON.stringify(demoPractice()), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return Buffer.from(
    JSON.stringify({
      format: 'terafolio-backup',
      v: 1,
      kdf,
      salt: salt.toString('base64url'),
      iv: iv.toString('base64url'),
      ct: ct.toString('base64url'),
    }),
  );
}
