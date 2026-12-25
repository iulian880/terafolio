import type { AuditEventType, ErrorCode } from '@terafolio/shared';

/** Account, email, recovery kit, PIN. Two-factor setup is an optional part of the email step. */
export const ONBOARDING_STEPS = 4;

/** The document that stops a backup; without a name it is the practice logo. */
const backupDocument = (name?: string, dossier?: string) =>
  (name ? 'Documentul „' + name + '”' : 'Logoul cabinetului') +
  (dossier ? ' din dosarul ' + dossier : '');

export const t = {
  account: {
    title: 'Șterge contul',
    warningTitle: 'Ștergerea este definitivă',
    consequences:
      'Se șterg imediat toate dosarele, documentele și setările contului de pe server și de pe acest dispozitiv. Backup-urile bazei de date ale operatorului expiră în 30 de zile. Ședințele deja trimise în calendarul Google sau Apple rămân acolo.',
    backupHint: 'Dacă vrei să păstrezi datele, exportă mai întâi un backup criptat.',
    backupLink: 'Mergi la Backup',
    passwordLabel: 'Parola contului',
    confirmLabel: 'Confirmare',
    confirmHint: 'Tastează ȘTERG (merge și fără diacritice).',
    deleteAction: 'Șterge definitiv contul',
    deletedToast: 'Contul a fost șters.',
  },
  serverView: {
    title: 'Ce vede serverul',
    intro:
      'Conținutul clinic este criptat pe dispozitivele tale înainte să plece. Serverul vede doar următoarele:',
    items: [
      'Emailul contului și datele contului: creare, verificare, ultima autentificare.',
      'Cum este folosit contul: numărul autentificărilor, timpul total cu aplicația deblocată și vizibilă, prima și ultima zi de folosire, ultima activitate și spațiul ocupat. Administratorul vede lângă emailul contului autentificările, timpul total și ultima activitate, precum și ce conturi sunt conectate acum.',
      'Amprenta cheii de autentificare, cheia datelor împachetată (criptată), amprenta dovezii de cheie, saltul și parametrii de derivare, secretul 2FA criptat.',
      'Numărul, mărimea și momentul modificării înregistrărilor și documentelor criptate, fără tipul sau conținutul lor.',
      'Valoarea contoarelor de protocoale, de dosare și de chitanțe, adică numărul lor.',
      'Pentru fiecare invitație în portalul pacientului: dosarul criptat de care ține, data expirării, numărul modificărilor și dacă există un răspuns. Pagina și răspunsul sunt criptate, iar serverul nu cunoaște linkul sau codul de acces.',
      'Dacă îți conectezi calendarul Google sau Apple: ora, durata și codul clientului din fiecare programare, orele din calendarul „Terafolio” și datele de conectare (autorizarea Google sau adresa contului Apple și parola specifică aplicației), doar cât durează sincronizarea. Nu le păstrăm.',
      'Codul de recuperare, numai dacă bifezi să îl primești și pe email, la înregistrare sau când se generează unul nou, și doar cât durează trimiterea. Nu îl păstrăm, dar rămâne în căsuța ta de email: după ce salvezi kitul, șterge mesajul. Dacă nu bifezi, codul nu ajunge la server.',
      'IP-ul trunchiat și browserul: pentru fiecare sesiune, până expiră sau o zi după ce o închizi; pentru evenimentele de securitate, 90 de zile.',
      'Contoare care limitează încercările repetate, legate de IP-ul trunchiat, de o amprentă a emailului, de cont sau de sesiune, șterse în cel mult două zile.',
      'Versiunea documentelor legale pe care le-ai acceptat și momentul acceptării.',
      'Jurnalele tehnice ale serverului web: IP-ul trunchiat, browserul, adresa cererii fără parametri și rezultatul ei, cu rotație automată (cel mult 30 MB pentru fiecare componentă).',
      'După ștergerea contului: doar amprentele sesiunilor șterse, fără email sau alt identificator, timp de 90 de zile sau până la expirarea sesiunii „Mereu” dacă aceasta este mai lungă (cel mult 365 de zile), ca celelalte dispozitive să afle că trebuie să-și golească datele.',
    ],
    neverTitle: 'Ce nu vede niciodată',
    never:
      'Numele și celelalte date ale clienților, protocoalele, plățile, scalele, răspunsurile din portal, documentele, logoul, numele tău, parola contului și parola de backup. Fără sincronizarea cu Google sau Apple, nici codurile clienților și programările.',
    operatorBackups:
      'Operatorul face copii de siguranță ale bazei de date, păstrate 30 de zile. În ele, conținutul clinic rămâne criptat, iar emailul și datele tehnice de mai sus apar așa cum sunt pe server. După ștergerea contului, datele tale dispar din copii în cel mult 30 de zile.',
  },
  backup: {
    exportTitle: 'Exportă backup',
    exportDescription:
      'Fișierul conține toate dosarele, protocoalele, programările, plățile, scalele, documentele și logoul. Este criptat pe acest dispozitiv cu parola de backup.',
    noBackupYet: 'Niciun backup încă pe acest dispozitiv.',
    lastBackup: (when: string) => 'Ultimul backup: ' + when,
    passwordWarning:
      'Fără parola de backup, fișierul nu poate fi deschis. Nu o putem recupera și nu este parola contului.',
    passwordLabel: 'Parola de backup',
    passwordRepeatLabel: 'Confirmă parola de backup',
    passwordHint: (n: number) => n + ' caractere introduse · minimum 10',
    passwordAdvice: 'Folosește o frază lungă, diferită de parola contului.',
    strength: {
      slaba: 'Parolă slabă',
      acceptabila: 'Parolă acceptabilă',
      buna: 'Parolă bună',
    },
    encrypting: 'Se criptează backup-ul…',
    verifying: 'Se verifică parola și fișierul…',
    exportAction: 'Exportă backup',
    exported: 'Backup salvat.',
    documentUnavailable: (name?: string, dossier?: string) =>
      backupDocument(name, dossier) +
      ' nu a putut fi descărcat. Conectează-te la internet și încearcă din nou; nu s-a salvat niciun fișier.',
    documentGone: (name?: string, dossier?: string) =>
      backupDocument(name, dossier) +
      ' nu mai este pe server, așa că nu s-a salvat niciun fișier. ' +
      (name
        ? 'Dacă îl ai pe alt dispozitiv, oprește întâi internetul acolo (modul avion), apoi deblochează aplicația, descarcă documentul și închide aplicația înainte să pornești la loc internetul. Întreabă administratorul înainte să îl ștergi din dosar.'
        : 'Încarcă-l din nou sau elimină-l la Setări → Cabinet, apoi exportă din nou.'),
    progress: (done: number, total: number) => 'Se pregătește backup-ul: ' + done + ' din ' + total,
    importTitle: 'Importă backup',
    importDescription: 'Alege un fișier de backup Terafolio și parola cu care a fost creat.',
    chooseFile: 'Alege fișierul de backup',
    noFile: 'Niciun fișier ales.',
    importPasswordLabel: 'Parola backup-ului',
    modeLabel: 'Ce se întâmplă cu datele de acum',
    modeMerge: 'Adaugă doar ce lipsește',
    modeReplace: 'Înlocuiește tot',
    importAction: 'Importă backup',
    replaceTitle: 'Înlocuiești toate datele?',
    replaceDescription:
      'Dosarele și documentele care nu sunt în backup vor fi șterse de pe toate dispozitivele. Acțiunea nu poate fi anulată.',
    replaceConfirm: 'Înlocuiește tot',
    imported: (records: number, documents: number) =>
      'Backup importat: ' + records + ' înregistrări și ' + documents + ' documente.',
    skippedReceipts: (labels: readonly string[]) =>
      'Nu am importat chitanțele care au același număr cu altele din cont: ' +
      labels.join(', ') +
      '. Le găsești în continuare în fișierul de backup; păstrează-l.',
    wrongPassword: 'Parolă de backup greșită sau fișier deteriorat.',
    invalidFile: 'Fișierul nu este un backup Terafolio.',
    bannerStale: 'Ultimul backup e mai vechi de 30 de zile.',
    bannerNever: 'Nu ai încă niciun backup al dosarelor.',
    bannerAction: 'Fă un backup',
    bannerSnooze: 'Amână',
  },
  security: {
    wrongCode: 'Cod de recuperare greșit.',
    recoverHint:
      'Ai nevoie de acces la email, de codul din kit și, dacă ai activat 2FA, de un cod din aplicația de autentificare sau de rezervă.',
    rotateHint:
      'După schimbarea parolei vei primi un kit nou. Vechiul cod de recuperare nu va mai funcționa.',
    retryHint:
      'Nu am primit confirmarea schimbării parolei. Reîncearcă fără să închizi această pagină.',
    lostHint:
      'Dacă nu mai ai niciun cod de rezervă, confirmă cererea prin email. Dezactivarea 2FA durează 7 zile.',
    lostDate: (date: string) => 'Autentificarea în doi pași va fi dezactivată pe ' + date + '.',
    waiting:
      'În cele 7 zile de așteptare poți anula cererea de pe un dispozitiv autentificat. La următoarea autentificare după dezactivare vei configura din nou 2FA.',
    pending: (date: string) =>
      'A fost cerută dezactivarea 2FA. Se aplică pe ' +
      date +
      '. Dacă nu ai fost tu, anulează acum.',
    cancelReset: 'Anulează',
    currentPassword: 'Parolă curentă',
    currentPin: 'PIN curent',
    passwordMode: 'Folosește parola contului',
    newPin: 'Alege un PIN nou de 4–12 cifre pentru acest dispozitiv.',
    resetDevice: 'Resetează parola de pe acest dispozitiv',
    resetHint:
      'Îți trimitem un cod de verificare prin email. Folosește-l aici pentru a alege o parolă nouă.',
    sessions: {
      title: 'Sesiuni active',
      description:
        'Dispozitivele autentificate în contul tău. Revocă orice sesiune pe care nu o recunoști.',
      thisDevice: 'Acest dispozitiv',
      remembered: {
        '30': 'Memorat 30 de zile',
        '90': 'Memorat 90 de zile',
        always: 'Memorat mereu',
      },
      lastSeen: (when: string) => 'Ultima activitate ' + when,
      ip: (ip: string) => 'IP ' + ip,
      revoke: 'Revocă',
      revokeLabel: (device: string) => 'Revocă sesiunea ' + device,
      revokeTitle: 'Revoci sesiunea?',
      revokeDescription: (device: string) =>
        'Dispozitivul ' + device + ' va fi deconectat imediat și va cere o nouă autentificare.',
      revokeOthers: 'Deconectează celelalte dispozitive',
      revokeOthersConfirm: 'Deconectează',
      revokeOthersDescription:
        'Toate celelalte dispozitive vor fi deconectate imediat. Acest dispozitiv rămâne autentificat.',
      revoked: 'Sesiunea a fost revocată.',
      revokedOthers: (n: number) =>
        n === 1 ? 'Un dispozitiv a fost deconectat.' : n + ' dispozitive au fost deconectate.',
      loadError: 'Nu am putut încărca sesiunile.',
    },
    audit: {
      title: 'Jurnal de securitate',
      description:
        'Ultimele 50 de evenimente ale contului. Jurnalul nu conține date clinice și se păstrează 90 de zile.',
      empty: 'Niciun eveniment încă.',
      loadError: 'Nu am putut încărca jurnalul.',
      types: {
        login: 'Autentificare',
        login_esuat: 'Autentificare eșuată',
        parola_schimbata: 'Parolă schimbată',
        recuperare: 'Cont recuperat',
        '2fa_configurat': '2FA configurat',
        coduri_rezerva_regenerate: 'Coduri de rezervă regenerate',
        '2fa_pierdut_cerere': 'Cerere de dezactivare 2FA',
        '2fa_pierdut_anulat': 'Cerere de dezactivare 2FA anulată',
        '2fa_resetat': '2FA dezactivat după așteptare',
        cod_recuperare_regenerat: 'Cod de recuperare regenerat',
        resetare_dispozitiv: 'Parolă resetată de pe dispozitiv',
        sesiune_revocata: 'Sesiune revocată',
        sesiuni_revocate_toate: 'Celelalte dispozitive deconectate',
        '2fa_verificare_esuata': 'Verificare în doi pași eșuată',
        deblocare_esuata: 'Deblocare eșuată (parolă greșită)',
      } satisfies Record<AuditEventType, string>,
    },
    rotate: 'Generează un cod de recuperare nou',
    rotateWarning: 'Codul vechi nu va mai funcționa. Salvează kitul nou în locul celui vechi.',
    backups: 'Regenerează codurile de rezervă',
    backupsWarning:
      'Codurile vechi vor deveni invalide. Introdu codul din aplicația de autentificare.',
    verifyFactor: 'Introdu un cod din aplicația actuală de autentificare sau un cod de rezervă.',
    interrupted:
      'Recuperarea a fost întreruptă pentru că aplicația s-a blocat sau te-ai deconectat în alt tab. Dacă ai trimis deja parola nouă, intră în cont cu ea și generează un cod de recuperare nou din Setări → Securitate. Altfel, începe din nou.',
    totalLoss:
      'Fără parolă, fără codul de recuperare din kit și fără un dispozitiv autentificat, datele nu pot fi recuperate.',
  },
  preferences: {
    default: 'implicit',
    offline: (n: number) =>
      'Offline · ' + n + (n === 1 ? ' modificare în așteptare' : ' modificări în așteptare'),
    error: 'Eroare de sincronizare · Reîncearcă',
    sync: 'Starea sincronizării',
    numberRange: (min: number, max: number) =>
      'Introdu un număr întreg între ' + min + ' și ' + max + '.',
    device: 'Pe acest dispozitiv',
  },
  access: {
    privacy: 'Datele cabinetului sunt criptate pe dispozitiv.',
    signUp: 'Creează un cont',
    login: 'Intră în cont',
    forgot: 'Am uitat parola',
    lost: 'Am pierdut accesul la 2FA',
    backup: 'Folosește un cod de rezervă',
    authenticator: 'Folosește aplicația de autentificare',
    backupLabel: 'Cod de rezervă',
    second: 'Confirmă autentificarea',
    secondHint:
      'Introdu un cod nou din aplicația de autentificare. Fiecare cod poate fi folosit o singură dată.',
    invalidFactor: 'Cod greșit sau deja folosit. Încearcă un cod nou.',
    wait: (sec: number) =>
      'Prea multe încercări. Încearcă din nou peste ' + Math.ceil(sec / 60) + ' min.',
    verify: 'Verifică adresa de email',
    sent: (email: string) =>
      'Am trimis un cod de 8 cifre la ' + email + '. Codul este valabil 15 minute.',
    resend: 'Retrimite codul',
    resendIn: (sec: number) => 'Retrimite codul peste ' + sec + ' s',
    progress: (n: number, optional = false) =>
      'Pasul ' + n + ' din ' + ONBOARDING_STEPS + (optional ? ' · opțional' : ''),
    generate: 'Se generează cheile…',
    mismatch: 'Parolele nu coincid.',
    minimum: (n: number) => n + ' caractere introduse · minimum 12',
    manual: 'Cheie pentru configurare manuală',
    qr: 'Cod QR pentru configurarea aplicației de autentificare',
    backups: 'Coduri de rezervă',
    backupsHint:
      'Dacă nu ai acces la aplicația de autentificare, poți folosi unul dintre aceste coduri. Fiecare funcționează o singură dată.',
    backupFile: 'Descarcă fișierul TXT',
    saved: 'Le-am salvat',
    savedKit: 'Am salvat codul',
    getKit: 'Descarcă kitul PDF',
    kitSent:
      'Ți-am trimis codul și prin email. Descarcă documentul, păstrează-l separat de parolă, apoi șterge mesajul.',
    kitNotSent:
      'Codul apare numai aici și nu a ajuns la server. Descarcă documentul și păstrează-l separat de parolă.',
    emailCode: 'Trimite-mi codul și pe email',
    emailCodeRisk:
      'Codul trece prin server și rămâne în căsuța ta de email. Fără autentificarea în doi pași, cine îți poate citi emailul îți poate deschide contul. Dacă nu bifezi, codul nu ajunge la server.',
    newKit: 'Generează kitul de recuperare',
    newKitInfo: 'Vei primi un cod și un PDF. Ai nevoie de cod dacă uiți parola.',
    pinAgain: 'Confirmă PIN-ul',
    pinMismatch: 'PIN-urile trebuie să coincidă și să conțină între 4 și 12 cifre.',
    cooldown: (s: number) => 'PIN blocat. Încearcă din nou peste ' + s + ' s.',
    attempts: (n: number) =>
      'PIN incorect. Încercări rămase până la blocare\u00a0—\u00a0' + n + '.',
    firstOffline:
      'Conectează-te la internet pentru a continua. Deblocarea offline este disponibilă dacă ai configurat un PIN pe acest dispozitiv.',
    other: 'Folosește alt cont',
    dirty:
      'Pe acest dispozitiv există modificări nesincronizate. Conectează-te la contul inițial și sincronizează-le înainte de deconectare sau de schimbarea contului.',
    storage:
      'Stocarea locală nu este disponibilă. Închide celelalte file cu Terafolio, apoi verifică permisiunile browserului și spațiul liber.',
    offlinePassword: 'Ai nevoie de internet pentru deblocarea cu parola.',
    pinMode: 'Folosește PIN-ul',
    ready: 'Modificările au fost salvate.',
    refresh: 'Versiune nouă disponibilă',
    update: 'Actualizează',
    updateFailed: 'Actualizarea nu a reușit. Încearcă din nou.',
  },
  kit: {
    title: 'Kit de recuperare — Terafolio',
    how: 'Cum recuperezi accesul',
    instructions:
      'În aplicație, alege „Am uitat parola”. Introdu adresa de email, codul de confirmare primit prin email, codul de recuperare de mai sus și, dacă ai activat 2FA, un cod din aplicația de autentificare sau de rezervă. Alege o parolă nouă și salvează noul kit. Acest cod va expira după recuperare.',
    keep: 'Păstrează documentul într-un loc sigur, separat de parolă. Nu trimite codul altei persoane.',
    warning:
      'Fără parolă, fără acest cod și fără un dispozitiv autentificat, datele nu pot fi recuperate.',
  },
  app: {
    name: 'Terafolio',
    subtitle: 'Cabinet psihoterapie',
    skipToContent: 'Sari la conținut',
    loading: 'Se încarcă...',
  },
  nav: {
    astazi: 'Astăzi',
    biblioteca: 'Bibliotecă',
    calendar: 'Calendar',
    rapoarte: 'Rapoarte',
    financiar: 'Încasări',
    setari: 'Setări',
    collapseSidebar: 'Restrânge meniul lateral',
    expandSidebar: 'Extinde meniul lateral',
    lockNow: 'Blochează acum',
    mainNavLabel: 'Navigație principală',
    mobileNavLabel: 'Bara de navigare',
  },
  common: {
    save: 'Salvează',
    saving: 'Se salvează…',
    cancel: 'Renunță',
    close: 'Închide',
    confirm: 'Confirmă',
    continue: 'Continuă',
    back: 'Înapoi',
    delete: 'Șterge',
    edit: 'Modifică',
    copy: 'Copiază',
    copied: 'Copiat',
    retry: 'Reîncearcă',
    loading: 'Se încarcă...',
    yes: 'Da',
    no: 'Nu',
    optional: 'Opțional',
    required: 'Obligatoriu',
  },
  contact: {
    email: 'petcuiulian@icloud.com',
    phone: '+40 747 102 040',
    phoneHref: 'tel:+40747102040',
    help: 'Ai nevoie de ajutor?',
    title: 'Ajutor și contact',
    // ⁠ (word joiner) keeps „scrie-mi” and „sună-mă” on one line on narrow screens.
    hint: 'Pentru orice întrebare, problemă sau idee.',
    write: 'Ai o întrebare sau o idee? Scrie-⁠mi sau sună-⁠mă:',
  },
  legal: {
    heading: 'Documente legale',
    terms: 'Termeni și condiții',
    privacy: 'Politica de confidențialitate',
    dpa: 'Acordul de prelucrare a datelor',
    termsLink: 'Termenii și condițiile',
    version: (date: string) => 'Versiunea din ' + date,
    back: 'Înapoi',
    contents: 'Cuprins',
    others: 'Celelalte documente',
    questions: 'Întrebări despre aceste documente? Scrie-⁠mi sau sună-⁠mă:',
    consentTerms: 'Am citit și accept Termenii și condițiile și Acordul de prelucrare a datelor.',
    consentExpress: (section: number) =>
      `Accept în mod expres clauzele din secțiunea ${section} a Termenilor: limitarea răspunderii, suspendarea și închiderea contului, modificarea termenilor, transferul contractului, legea aplicabilă și instanța competentă.`,
    consentDocs: 'Citește documentele (se deschid într-o filă nouă):',
    update: {
      title: 'Am actualizat documentele legale',
      hint: (date: string) =>
        `Termenii și Acordul de prelucrare a datelor au o versiune nouă, din ${date}. Citește-le și acceptă-le ca să continui. Am actualizat și Politica de confidențialitate, care te informează și nu cere acceptare.`,
      changesTitle: 'Ce este nou',
      changes: [
        'Portalul nu este un canal pentru urgențe: răspunsurile apar numai când deschizi aplicația.',
        'Dacă îți conectezi calendarul Google sau Apple, ora, durata și codul clientului trec necriptate prin server. Nu le păstrăm.',
        'Informează-ți clienții despre portal, mementouri și calendarul conectat, dacă le folosești.',
        'Administratorul vede câte autentificări are contul și cât timp este folosit în total. Te poți opune.',
        'Codul de recuperare ajunge pe email numai dacă bifezi asta când generezi kitul. Altfel, nu ajunge la server.',
      ],
      submit: 'Accept și continui',
      declineTitle: 'Nu ești de acord?',
      decline:
        'Poți să exporți un backup cu toate datele și apoi să ștergi contul. Celelalte funcții rămân închise până accepți.',
      backup: 'Exportă un backup',
      deleteAccount: 'Șterge contul',
    },
  },
  crash: {
    title: 'Pagina nu s-a putut afișa',
    hint: 'A apărut o eroare sau conexiunea s-a întrerupt. Reîncarcă pagina pentru a continua.',
    reload: 'Reîncarcă pagina',
  },
  errors: {
    invalid_input: 'Datele introduse nu sunt valide. Verifică câmpurile completate.',
    unauthorized: 'Sesiunea a expirat. Autentifică-te din nou.',
    forbidden: 'Nu ai permisiunea pentru această acțiune.',
    totp_required: 'Introdu codul din aplicația de autentificare în doi pași.',
    invalid_credentials: 'Adresa de email sau parola este incorectă.',
    invalid_code: 'Codul introdus nu este corect.',
    code_expired: 'Codul a expirat. Solicită un cod nou.',
    too_many_attempts: 'Prea multe încercări eșuate. Încearcă mai târziu.',
    rate_limited: 'Prea multe cereri într-un timp scurt. Așteaptă câteva momente.',
    email_taken: 'Există deja un cont asociat acestei adrese de email.',
    onboarding_required: 'Finalizează configurarea inițială de securitate pentru a continua.',
    dek_proof_invalid: 'Cheia de criptare nu a putut fi verificată. Încearcă din nou.',
    conflict:
      'Datele au fost modificate pe alt dispozitiv. Sincronizează și verifică modificările.',
    payload_too_large: 'Conținutul depășește dimensiunea maximă permisă.',
    quota_exceeded: 'Spațiul de stocare disponibil pentru cont (250 MB) a fost depășit.',
    email_unverified: 'Confirmă adresa de email înainte de a încărca documente.',
    invalid_iv: 'Vectorul de inițializare criptografic este invalid.',
    not_found: 'Resursa solicitată nu a fost găsită.',
    cannot_revoke_current: 'Sesiunea acestui dispozitiv se încheie din „Ieși din cont”.',
    invalid_confirmation: 'Tastează exact cuvântul ȘTERG pentru confirmare.',
    account_deleted: 'Contul a fost șters.',
    terms_outdated:
      'Documentele legale s-au actualizat între timp. Reîncarcă pagina și citește versiunea nouă.',
    internal: 'A apărut o eroare internă. Încearcă din nou.',
    network: 'Conexiunea la server nu este disponibilă.',
    unknown: 'A apărut o eroare neașteptată.',
  } satisfies Record<ErrorCode | 'network' | 'unknown', string>,
  auth: {
    loginTitle: 'Autentificare',
    loginSubtitle: 'Accesează seiful criptat al cabinetului.',
    registerSubtitle: 'Creează contul criptat de la un capăt la altul.',
    emailLabel: 'Adresă de email',
    emailPlaceholder: 'nume@cabinet.ro',
    passwordLabel: 'Parolă',
    newPasswordLabel: 'Parolă nouă',
    confirmPasswordLabel: 'Confirmă parola',
    showPassword: 'Arată parola',
    hidePassword: 'Ascunde parola',
    totpLabel: 'Cod 2FA (6 cifre)',
    loginSubmit: 'Autentifică-te',
    registerSubmit: 'Creează contul',
    switchToRegister: 'Nu ai cont? Creează unul nou',
    whatIs: 'Ce este Terafolio?',
    switchToLogin: 'Ai deja cont? Autentifică-te',
  },
  onboarding: {
    title: 'Configurare securitate inițială',
    recoveryStepTitle: 'Kit de recuperare',
    totpStepTitle: 'Autentificare în doi pași (2FA)',
    totpStepDescription:
      'Scanează codul QR cu aplicația de autentificare și confirmă cu un cod de 6 cifre.',
    pinStepTitle: 'PIN de deblocare rapidă',
    pinStepDescription:
      'Opțional. Alege 4–12 cifre pentru deblocare rapidă, inclusiv fără internet.',
    completeAction: 'Finalizează configurarea',
  },
  lock: {
    title: 'Seif blocat',
    subtitle: 'Introdu PIN-ul pentru a debloca datele locale.',
    pinLabel: 'PIN de deblocare',
    unlockButton: 'Deblochează',
    usePassword: 'Deblochează cu parola contului',
    keypad: 'Tastatură PIN',
    erase: 'Șterge',
    eraseLabel: 'Șterge ultima cifră',
    ok: 'OK',
    okLabel: 'OK, deblochează',
    digits: (n: number, of?: number) => {
      if (of) return `${n} din ${of} cifre introduse`;
      return n === 1 ? '1 cifră introdusă' : n + ' cifre introduse';
    },
    pinLockedOut: 'Prea multe încercări cu PIN. Deblochează cu parola contului.',
    offlineFirstTitle: 'Ai nevoie de internet',
  },
  recovery: {
    title: 'Recuperare acces cu codul de recuperare',
    subtitle: 'Introdu codul de recuperare din kit și setează o parolă nouă.',
    codeLabel: 'Cod de recuperare',
    submit: 'Resetează parola',
    lostTotpTitle: 'Resetare autentificare în doi pași (2FA)',
    emailCodeLabel: 'Cod de verificare din email (8 cifre)',
    sendEmailCode: 'Trimite cod pe email',
  },
  settings: {
    title: 'Setări',
    subtitle: 'Preferințe sincronizate criptat și securitatea contului.',
    profileTab: 'Cabinet',
    lookTab: 'Aspect',
    lookRow: 'Aspect',
    lookRowHint: 'Temă, culori și stilul dosarelor',
    lookTitle: 'Aspect',
    helpTab: 'Ajutor',
    helpRow: 'Ajutor',
    helpRowHint: 'Contact, ghiduri și instalare',
    helpTitle: 'Ajutor',
    densityLabel: 'Spațiere',
    densityComfortable: 'Confortabilă',
    densityCompact: 'Compactă',
    securityTab: 'Securitate',
    profileTitle: 'Cabinetul tău',
    securityTitle: 'Securitate',
    therapistName: 'Nume psihoterapeut',
    practiceName: 'Denumire cabinet',
    autoLockLabel: 'Blocare automată după',
    autoLockMinutes: (min: number) => `${min} ${min === 1 ? 'minut' : 'minute'}`,
    autoLockShort: (min: number) => `${min} min`,
    themeLabel: 'Temă interfață',
    themeSystem: 'Sistem',
    themeLight: 'Luminos',
    themeDark: 'Întunecat',
    appearance: 'Aspect',
    paletteLabel: 'Tema',
    designLabel: 'Stilul dosarelor',
    palettes: {
      forest: 'Pădure',
      rose: 'Trandafir',
      lavender: 'Lavandă',
      peach: 'Piersică',
      sage: 'Salvie',
      ocean: 'Ocean',
      plum: 'Prună',
      graphite: 'Grafit',
      aurora: 'Auroră',
      sunset: 'Apus',
      midnight: 'Miezul nopții',
      amber: 'Chihlimbar',
    },
    designs: { atelier: 'Atelier', petals: 'Petale', studio: 'Studio' },
    designDescriptions: {
      atelier: 'Raft de lemn și dosare din carton.',
      petals: 'Hârtie colorată, motive botanice și forme rotunjite.',
      studio: 'Fișe compacte, linii fine și titluri fără serife.',
    },
    resetLook: 'Revino la aspectul inițial',
    defaultDurationLabel: 'Durată (minute)',
    defaultFeeLabel: 'Onorariu (RON)',
    changePassword: 'Schimbă parola',
    changePin: 'Schimbă PIN-ul',
    resetTotp: 'Reconfigurează 2FA',
    logout: 'Deconectează-te',
    profileRow: 'Cabinet',
    profileRowHint: 'Nume, onorariu, siglă și șablon de protocol',
    securityRow: 'Securitate',
    securityRowHint: 'Parolă, PIN, blocare automată și sesiuni',
    backupTab: 'Backup',
    accountTab: 'Cont',
    accountRow: 'Ștergerea contului',
    accountRowHint: 'Șterge definitiv contul și toate datele',
    accountTitle: 'Contul tău',
    serverTitle: 'Ce vede serverul',
    agreementTitle: 'Acord terapeutic și GDPR',
    serverDescription: 'Metadatele tehnice pe care serverul le poate vedea.',
    backupRow: 'Backup criptat',
    backupRowHint: 'Copie a dosarelor, protejată cu parolă',
    backupTitle: 'Backup criptat',
    active: 'Activă',
    inactive: 'Inactivă',
    resetScheduled: 'Dezactivare programată',
    configured: 'Configurat',
    missing: 'Lipsește',
    pinSet: 'Setat',
    pinUnset: 'Nesetat',
    unknown: 'Indisponibil offline',
    hints: {
      changePassword: 'Ai nevoie de parola curentă.',
      changePin: 'Doar pentru acest dispozitiv.',
      resetDevice: 'Fără parola veche: primești un cod pe email.',
      resetTotp: 'Pentru un telefon nou. Ai nevoie de un cod 2FA sau de rezervă.',
      backups: 'Codurile vechi devin invalide.',
      rotate: 'Primești un kit PDF nou. Codul vechi nu mai funcționează.',
    },
    badge: {
      synced: 'Salvat local și sincronizat',
      saving: 'Se salvează…',
      syncing: 'Salvat local · se sincronizează…',
      offline: (n: number) => 'Salvat local · offline' + (n ? ' · ' + n + ' în așteptare' : ''),
      syncError: 'Salvat local · sincronizare eșuată',
      saveError: 'Nesalvat pe acest dispozitiv',
    },
  },
  sync: {
    oversized: 'Înregistrare prea mare pentru sincronizare',
    oversizedHelp:
      'Datele sunt salvate doar pe acest dispozitiv. Exportă o copie înainte de a scurta textul, apoi reîncearcă sincronizarea.',
    failedSave: 'Modificările nu au putut fi salvate pe acest dispozitiv. Nu închide aplicația.',
    synced: 'Sincronizat',
    syncing: 'Se sincronizează…',
    offline: 'Mod offline',
    pending: 'Modificări locale în așteptare',
    error: 'Sincronizarea a eșuat',
    bannerOfflineDescription:
      'Modificările rămân salvate local și se vor sincroniza automat la revenirea conexiunii.',
  },
  codeInput: {
    digitAriaLabel: (label: string, index: number, total: number) =>
      `${label} — cifra ${index} din ${total}`,
  },
  library: {
    title: 'Bibliotecă',
    subtitle: 'Dosarele confidențiale ale cabinetului.',
    summary: (total: number, todayAppointments = 0) =>
      fmtCount(total, 'dosar', 'dosare') +
      (todayAppointments ? ` • ${todayAppointments} cu programare azi` : ''),
    newClient: '+ Client nou',
    newClientTitle: 'Client nou',
    searchPlaceholder: 'Nume sau cod…',
    searchLabel: 'Caută dosare',
    clearSearch: 'Șterge căutarea',
    viewShelf: 'Raft',
    viewList: 'Listă',
    viewSwitchLabel: 'Mod de afișare',
    filterAll: 'Toate',
    filterStatusLabel: 'Filtrează după status',
    status: {
      activ: 'Activ',
      pauza: 'În pauză',
      incheiat: 'Încheiat',
    },
    frequency: {
      saptamanal: 'Săptămânal',
      bilunar: 'Bilunar',
      lunar: 'Lunar',
      la_cerere: 'La cerere',
    },
    provisional: 'Provizoriu',
    provisionalHint: 'Număr provizoriu offline. Se va aloca numărul oficial la sincronizare.',
    pinned: 'Marcat',
    pinnedBadgeAria: 'Dosar marcat',
    pinAction: 'Marchează dosarul',
    unpinAction: 'Scoate marcajul',
    emptyTitle: 'Niciun dosar încă',
    emptyDescription: 'Adaugă primul dosar pentru a începe să lucrezi cu protocoalele de ședință.',
    emptyFilteredTitle: 'Niciun dosar nu corespunde căutării',
    emptyFilteredDescription: 'Modifică termenul de căutare sau filtrele de status.',
    resetFilters: 'Resetează filtrele',
    resultCount: (count: number) => fmtCount(count, 'dosar găsit', 'dosare găsite'),
    columns: {
      number: '#',
      code: 'Cod',
      status: 'Status',
      sessions: 'Ședințe',
      frequency: 'Frecvență',
      fee: 'Tarif',
      pin: 'Marcaj',
    },
    currency: 'RON',
    createSubmit: 'Creează dosarul',
    codeDuplicateError: 'Există deja un dosar activ sau în pauză cu acest cod.',
    codeInvalidError: 'Introdu un cod de 1–4 caractere (ex. AM, C01).',
    ageRangeError: 'Introdu o vârstă între 1 și 120 de ani.',
    feeRangeError: 'Introdu un tarif între 0 și 100000 RON.',
    startDateInvalidError: 'Introdu o dată calendaristică validă.',
    createError: 'Nu am putut crea dosarul. Încearcă din nou.',
    createdToast: 'Dosarul a fost creat.',
  },
  dossier: {
    title: 'Dosar client',
    subtitle: 'Date generale, cronologia ședințelor și planul terapeutic.',
    backToLibrary: 'Înapoi la bibliotecă',
    notFound: 'Dosarul solicitat nu a fost găsit.',
    tabsLabel: 'Secțiuni dosar',
    tabs: {
      general: 'Date generale',
      sessions: 'Ședințe',
      plan: 'Plan terapeutic',
      appointments: 'Programări',
      scales: 'Scale & Evoluție',
      documents: 'Documente',
    },
    newSession: '+ Ședință nouă',
    deleteDossier: 'Șterge dosarul',
    deleteTitle: 'Ștergere definitivă dosar',
    deleteWarningAll: (
      label: string,
      sessionCount: number,
      appointmentCount: number,
      scaleCount?: number,
      documentCount?: number,
    ) => {
      const extras =
        scaleCount !== undefined && documentCount !== undefined
          ? `, ${fmtCount(scaleCount, 'evaluare pe scale', 'evaluări pe scale')} și ${fmtCount(documentCount, 'document', 'documente')}`
          : ', evaluările pe scale și documentele atașate';
      return `Ești pe cale să ștergi definitiv dosarul ${label} împreună cu ${fmtCount(sessionCount, 'ședință', 'ședințe')}, plățile asociate, ${fmtCount(appointmentCount, 'programare', 'programări')}${extras}. Această acțiune nu poate fi anulată.`;
    },
    deleteExportCsv: 'Exportă înainte încasările (CSV)',
    deleteCodeLabel: (code: string) => `Tastează codul ${code} pentru a confirma`,
    deleteCodePlaceholder: 'Introdu codul dosarului',
    deleteConfirm: 'Șterge definitiv',
    deletedToast: 'Dosarul a fost șters.',
    fields: {
      code: 'Cod client',
      displayName: 'Nume pacient',
      codeHint: '1–4 caractere, de ex. AM',
      status: 'Status',
      age: 'Vârstă (ani)',
      startDate: 'Data începerii',
      fee: 'Tarif / ședință (RON)',
      frequency: 'Frecvență',
      reason: 'Motivul prezentării',
      notes: 'Observații generale',
      supervision: 'Dosar în supervizare',
    },
    plan: {
      goals: 'Obiective',
      approach: 'Abordare / intervenții',
      evolution: 'Evoluție',
      followUp: 'De urmărit',
    },
    sessions: {
      emptyTitle: 'Nu există încă ședințe înregistrate',
      emptyDescription: 'Apasă „+ Ședință nouă” pentru a deschide primul protocol ACCPI.',
      sessionTitle: (no: number) => `Ședința ${no}`,
      protocolLabel: (no: string) => `Protocol ${no}`,
      status: {
        in_lucru: 'În lucru',
        finalizata: 'Finalizată',
      },
      editedAfterFinalize: 'Modificat după finalizare',
    },
  },
  protocol: {
    title: 'PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ',
    subtitle: (min: number) => `Ședință standard ${min} min`,
    numberBoxLabel: 'PROTOCOL Nr.',
    numberLabel: 'Număr protocol',
    headerHint:
      'Modificările din antet se aplică doar acestui protocol. Numerotarea dosarului și a ședințelor rămâne neschimbată.',
    guidance: {
      q1: 'Primul contact cu clientul – notează pe scurt starea în care clientul se prezintă la începutul ședinței.',
      q2: '(Diagnosticul de ședință) – formulează succint tema sau nucleul care reiese din ședință.',
      q3: 'Notează pe scurt tema/focusul ședinței și ceea ce ai urmărit în lucrul cu clientul.',
      q4: 'Notează intervențiile utilizate în ședință.',
      q5: 'Notează concluziile ședinței și direcția pe care o ai în vedere pentru continuarea procesului.',
    },
    documentSubtitle: (min: number) =>
      `Protocolul documentează o ședință standard de psihoterapie de ${min} ${min % 100 >= 20 || min % 100 === 0 ? 'de ' : ''}minute.`,
    backToDossier: 'Înapoi la dosar',
    notFound: 'Protocolul solicitat nu a fost găsit.',
    focusEnter: 'Ecran complet',
    focusExit: 'Ieși din ecran complet',
    menu: 'Mai multe opțiuni',
    applyTemplate: 'Aplică șablonul',
    discardedToast: 'Ședința goală a fost eliminată.',
    editedAfterFinalizeAt: (date: string) => `Modificat după finalizare · ${date}`,
    editedAfterFinalizeFooter: (date: string) => `Modificat după finalizare la ${date}`,
    meta: {
      therapist: 'Psihoterapeut',
      client: 'Client',
      clientId: 'ID client',
      date: 'Data',
      sessionNo: 'Ședința nr.',
      duration: 'Durată (min)',
    },
    questions: {
      q1: '1. Cum este clientul astăzi?',
      q2: '2. Ce se conturează în această ședință?',
      q3: '3. Ce am lucrat astăzi?',
      q4: '4. Ce am făcut ca terapeut?',
      q5: '5. Cu ce rămân după această ședință și ce urmăresc mai departe?',
    },
    provisionalExportBlocked:
      'Exportul PDF și printarea sunt disponibile după sincronizarea numărului oficial.',
    provisionalClientBlocked:
      'Exportul PDF și printarea sunt disponibile după sincronizarea numărului oficial al dosarului.',
  },
  revisions: {
    button: (count: number) => `Versiuni anterioare (${count})`,
    title: 'Versiuni anterioare',
    description: 'Istoric read-only al modificărilor salvate după finalizarea protocolului.',
    empty: 'Nu există versiuni anterioare.',
    savedAt: (dateTime: string) => `Salvat la ${dateTime}`,
    previousVersion: 'Versiunea anterioară',
    unchanged: 'Fără modificări față de versiunea curentă.',
  },
  conflicts: {
    bannerTitle: 'Există o versiune paralelă de pe alt dispozitiv',
    bannerDescription: 'Un câmp de text lung a fost modificat simultan pe două dispozitive.',
    compareAction: 'Compară și rezolvă',
    sheetTitle: 'Rezolvare conflicte',
    detectedAt: (dateTime: string) => `Detectat la ${dateTime}`,
    currentLabel: 'Versiunea curentă',
    parallelLabel: 'Versiunea paralelă',
    keepCurrent: 'Păstrează versiunea curentă',
    takeParallel: 'Preia versiunea paralelă',
    combineBoth: 'Combină ambele',
    invalid: 'Versiunea paralelă conține date nevalide. Conflictul a fost păstrat.',
    tooLong:
      'Textul combinat depășește limita câmpului. Alege una dintre versiuni sau scurtează textul curent.',
    resolvedToast: 'Conflictul a fost rezolvat.',
    fields: {
      notes: 'Observații generale',
      planGoals: 'Obiective',
      planApproach: 'Abordare / intervenții',
      planEvolution: 'Evoluție',
      planFollowUp: 'De urmărit',
      q1: '1. Cum este clientul astăzi?',
      q2: '2. Ce se conturează în această ședință?',
      q3: '3. Ce am lucrat astăzi?',
      q4: '4. Ce am făcut ca terapeut?',
      q5: '5. Cu ce rămân după această ședință și ce urmăresc mai departe?',
      worksheet: 'Fișă de lucru',
      noteDraft: 'Notițe rapide',
      note: 'Notițe programare',
    },
  },
  command: {
    createError: 'Ședința nu a putut fi creată.',
    trigger: 'Căutare rapidă',
    shortcutHint: 'Ctrl+K',
    title: 'Căutare rapidă și acțiuni',
    placeholder: 'Nume, dată sau cuvinte din ședințe…',
    empty: 'Niciun rezultat găsit.',
    groups: {
      actions: 'Acțiuni rapide',
      dossiers: 'Dosare',
      protocols: 'Protocoale',
      appointments: 'Programări',
    },
    actions: {
      newClient: '+ Client nou',
      newSession: '+ Ședință nouă',
      newAppointment: '+ Programare nouă',
      focusEnter: 'Ecran complet',
      focusExit: 'Ieși din ecran complet',
      lockNow: 'Blochează acum',
      today: 'Astăzi',
      library: 'Bibliotecă',
      calendar: 'Calendar',
      reports: 'Rapoarte',
      financial: 'Încasări',
      settings: 'Setări',
    },
  },
  calendar: {
    title: 'Calendar',
    subtitle: 'Agenda ședințelor și programărilor cabinetului.',
    viewsLabel: 'Mod de afișare calendar',
    views: {
      agenda: 'Agendă',
      week: 'Săptămână',
      month: 'Lună',
    },
    today: 'Azi',
    todayBadge: 'Azi',
    prevPeriod: 'Perioada anterioară',
    nextPeriod: 'Perioada următoare',
    newAppointment: '+ Programare',
    newAppointmentTitle: 'Programare nouă',
    editAppointmentTitle: 'Modifică programarea',
    exportIcs: 'Exportă .ics',
    exportIcsTitle: 'Export calendar (.ics)',
    exportIcsPrivacyWarning:
      'Fișierul .ics nu este criptat și conține data și ora programărilor, vizibile în calendarul extern. Titlurile sunt strict anonimizate (ex. „Ședință #001”), fără cod client, motiv sau notițe clinice.',
    exportIcsConfirm: 'Descarcă .ics',
    exportIcsSuccess: 'Fișierul .ics a fost descărcat.',
    exportIcsRangeError: 'Data de început trebuie să fie anterioară sau egală cu data de final.',
    exportIcsEmpty: 'Nu există programări eligibile în intervalul ales.',
    exportIcsCountLabel: 'Programări incluse în export',
    statusLabel: 'Status prezență',
    status: {
      programata: 'Programată',
      confirmata: 'Confirmată',
      efectuata: 'Efectuată',
      anulata: 'Anulată',
      neprezentare: 'Neprezentare',
    },
    recurrenceLabel: 'Recurență',
    recurrence: {
      none: 'Fără recurență',
      weekly: 'Săptămânal',
      biweekly: 'Bilunar',
    },
    seriesEndLabel: 'Final serie',
    seriesEnd: {
      never: 'Fără dată de final',
      until: 'Până la data',
      count: 'După un număr de ocurențe',
    },
    seriesUntilLabel: 'Până la data',
    seriesCountLabel: 'Număr de ocurențe',
    editScopeLabel: 'Aplică modificările pentru',
    editScope: {
      single: 'Doar această ocurență',
      series: 'Toată seria',
    },
    deleteScopeSingle: 'Șterge doar această programare',
    deleteScopeSeries: 'Șterge toată seria',
    fields: {
      client: 'Client',
      date: 'Data',
      startTime: 'Ora de început',
      duration: 'Durată (min)',
      status: 'Status prezență',
      note: 'Notițe programare',
      notePlaceholder: 'Detalii logistice sau observații scurte…',
    },
    actions: {
      openProtocol: 'Deschide protocolul',
      markAndOpenProtocol: 'Marchează efectuată și deschide protocolul',
      edit: 'Modifică',
      delete: 'Șterge programarea',
      cancelAppointment: 'Anulează programarea',
      cancelOccurrence: 'Anulează ocurența',
      cancelSeries: 'Anulează seria',
    },
    confirmCancelAppointment: 'Ești sigur că vrei să anulezi această programare?',
    confirmCancelOccurrence: 'Ești sigur că vrei să anulezi doar această ocurență?',
    confirmCancelSeries: 'Ești sigur că vrei să anulezi întreaga serie de programări?',
    confirmDeleteAppointment: 'Ești sigur că vrei să ștergi definitiv această programare?',
    confirmDeleteOccurrence:
      'Ștergi doar această programare? Celelalte date din serie rămân în calendar.',
    keepProtocol: 'Protocolul asociat rămâne în dosar.',
    confirmDeleteSeries: 'Ești sigur că vrei să ștergi definitiv întreaga serie de programări?',
    selectClientPlaceholder: 'Selectează un client…',
    goToLibrary: 'Mergi la Bibliotecă',
    recurringBadge: 'Recurentă',
    emptyTitle: 'Nicio programare în această perioadă',
    emptyDescription: 'Adaugă o programare nouă pentru a organiza agenda cabinetului.',
    emptyCta: '+ Programare',
    emptyDay: 'Fără programări în această zi.',
    emptyDossierTitle: 'Nu există programări pentru acest dosar',
    emptyDossierDescription: 'Adaugă prima programare pentru a urmări calendarul ședințelor.',
    noClientsHint: 'Creează mai întâi un dosar în Bibliotecă pentru a putea adăuga programări.',
    validation: {
      clientRequired: 'Selectează un client.',
      dateInvalid: 'Introdu o dată calendaristică validă.',
      timeInvalid: 'Introdu o oră validă (HH:mm).',
      durationRange: 'Introdu o durată între 10 și 240 de minute.',
      countRange: 'Introdu un număr între 1 și 260.',
      untilInvalid: 'Data de final trebuie să fie egală sau ulterioară datei de început.',
    },
    toasts: {
      created: 'Programarea a fost adăugată.',
      updated: 'Programarea a fost actualizată.',
      deleted: 'Programarea a fost ștearsă.',
      seriesDeleted: 'Seria de programări a fost ștearsă.',
      changed: 'Programarea s-a modificat între timp. Verifică din nou calendarul.',
      statusUpdated: 'Statusul programării a fost actualizat.',
    },
    weekdays: ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'],
    weekdaysShort: ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du'],
    months: [
      'Ianuarie',
      'Februarie',
      'Martie',
      'Aprilie',
      'Mai',
      'Iunie',
      'Iulie',
      'August',
      'Septembrie',
      'Octombrie',
      'Noiembrie',
      'Decembrie',
    ],
  },
  financial: {
    title: 'Evidență financiară',
    periodLabel: 'Perioadă',
    periods: {
      currentMonth: 'Luna curentă',
      quarter: 'Ultimele 3 luni',
      year: 'Anul curent',
      all: 'Toate',
      custom: 'Interval personalizat',
    },
    dateFrom: 'De la',
    dateTo: 'Până la',
    filterStatus: 'Status plată',
    feeUnset: 'Tarif nesetat',
    kpi: {
      collected: 'Încasat',
      unpaid: 'De încasat',
      proBono: 'Pro bono',
      sessionsCount: (n: number) => fmtCount(n, 'ședință', 'ședințe'),
    },
    breakdownTitle: 'Cum s-a plătit',
    methods: {
      cash: 'Cash',
      card: 'Card',
      transfer: 'Transfer',
      unspecified: 'Nespecificat',
    },
    status: {
      platita: 'Plătită',
      neplatita: 'Neplătită',
      pro_bono: 'Pro bono',
    },
    exportCsvMonth: 'Exportă luna (CSV)',
    exportCsvAll: 'Exportă tot (CSV)',
    exportCsvSuccess: 'Fișierul CSV financiar a fost descărcat.',
    prevMonth: 'Luna anterioară',
    nextMonth: 'Luna următoare',
    filters: {
      all: 'Toate',
      neplatita: 'Neplătite',
      platita: 'Plătite',
      pro_bono: 'Pro bono',
    },
    collect: {
      start: 'Încasează',
      method: 'Cum s-a plătit',
      done: (amount: string, method: string) => `Încasat ${amount} · ${method}`,
      undo: 'Anulează',
      title: 'De încasat',
      rest: (n: number) => fmtCount(n, 'altă ședință', 'alte ședințe'),
    },
    columns: {
      date: 'Data',
      client: 'Client',
      dossier: 'Dosar',
      protocol: 'Protocol',
      amount: 'Sumă',
      status: 'Status',
      method: 'Metodă',
      actions: 'Acțiuni',
    },
    fields: {
      status: 'Status plată',
      method: 'Metodă plată',
      amount: 'Sumă (RON)',
    },
    emptyTitle: 'Nicio ședință în evidența financiară',
    emptyDescription:
      'Ședințele înregistrate în dosare vor apărea automat aici împreună cu situația plăților.',
    emptyFilteredTitle: 'Nicio înregistrare pentru filtrele selectate',
    emptyFilteredDescription: 'Modifică perioada sau filtrele pentru a vedea alte ședințe.',
    resetFilters: 'Resetează filtrele',
    toasts: {
      updated: 'Plata a fost actualizată.',
    },
  },
  pdf: {
    exportAction: 'Export PDF A4',
    editableAction: 'PDF editabil',
    overflow:
      'În PDF-ul editabil, derulează în câmpurile lungi. Pentru tipărirea întregului text, folosește „Export PDF A4”.',
    exporting: 'Se generează PDF…',
    printAction: 'Printare',
    shareTitle: (protocolNo: string) => `Protocol ${protocolNo}`,
    pageOf: (page: number, total: number) => `Pagina ${page} din ${total}`,
    exportError: 'Nu am putut genera documentul PDF. Încearcă din nou.',
  },
  scales: {
    title: 'Scale & Evoluție',
    subtitle: 'Evaluări clinice standardizate și evoluția scorurilor în timp.',
    addTitle: 'Evaluare clinică nouă',
    deleteAction: 'Șterge evaluarea',
    deleteConfirmTitle: 'Ștergere evaluare',
    deleteConfirmDescription: 'Ești sigur că vrei să ștergi definitiv această evaluare?',
    types: {
      phq9: 'PHQ-9 (Depresie)',
      gad7: 'GAD-7 (Anxietate)',
      who5: 'WHO-5 (Stare de bine)',
      core10: 'CORE-10 (Suferință psihologică)',
      ypcore: 'YP-CORE (Adolescenți, 11–16 ani)',
      custom: 'Scală personalizată',
    },
    /** When a scale fits, for the therapist who chooses one. */
    use: {
      phq9: 'Tristețe, lipsă de energie sau de interes.',
      gad7: 'Îngrijorare, tensiune sau teamă.',
      who5: 'Orice caz, chiar și fără un simptom anume. Cel mai scurt.',
      core10: 'Adulți. Starea generală și progresul de la o ședință la alta.',
      ypcore: 'Starea generală și progresul, în cuvinte pentru adolescenți.',
    },
    /** How to read a score that has no severity bands in the app. */
    reading: {
      phq9: '',
      gad7: '',
      stres10: '',
      who5: 'Scorul mai mare înseamnă o stare mai bună. Sub 50, OMS sugerează o evaluare suplimentară.',
      core10:
        'Scorul mai mare înseamnă mai multă suferință. Aplicația nu afișează praguri de severitate pentru CORE-10, doar evoluția.',
      ypcore:
        'Scorul mai mare înseamnă mai multă suferință. Aplicația nu afișează praguri de severitate pentru YP-CORE, doar evoluția.',
    },
    severity: {
      minimal: 'Minimă',
      mild: 'Ușoară',
      moderate: 'Moderată',
      moderately_severe: 'Moderat-severă',
      severe: 'Severă',
    },
    riskAlertTitle: (scale: string, no: number) => `Alertă clinică — ${scale} item ${no} pozitiv`,
    riskAlertBody: (no: number) =>
      `Clientul a raportat gânduri legate de auto-vătămare sau suicid (item ${no} > 0). Evaluează riscul imediat și documentează planul de siguranță.`,
    form: {
      customName: 'Denumire scală personalizată',
      date: 'Data evaluării',
      score: 'Scor total',
      maxScore: 'Scor maxim',
      notes: 'Observații clinice',
      save: 'Salvează evaluarea',
      notDiagnosis:
        'Scorul și pragul de severitate urmează regulile publicate ale scalei și sunt orientative, nu un diagnostic. Interpretarea clinică îți aparține.',
    },
    chart: {
      title: 'Evoluția scorurilor',
      filterAll: 'Toate scalele',
      empty: 'Adaugă cel puțin două evaluări pe aceeași scală pentru a urmări evoluția grafică.',
    },
    emptyTitle: 'Nu există evaluări pe scale încă',
    emptyDescription:
      'Înregistrează scoruri PHQ-9, GAD-7 sau scale personalizate pentru a urmări evoluția clinică.',
    emptyCta: '+ Evaluare nouă',
    toasts: {
      created: 'Evaluarea a fost salvată.',
      updated: 'Evaluarea a fost actualizată.',
      deleted: 'Evaluarea a fost ștearsă.',
    },
  },
  supervision: {
    title: 'Supervizare',
    markDossier: 'Marchează dosarul pentru supervizare',
    unmarkDossier: 'Scoate dosarul din supervizare',
    markSession: 'Marchează ședința pentru supervizare',
    unmarkSession: 'Scoate ședința din supervizare',
    dossierBadge: 'Supervizare',
    sessionBadge: 'De discutat în supervizare',
    filterLabel: 'În supervizare',
    filterActive: 'Afișare doar dosare în supervizare',
    pdfAction: 'Rezumat de caz PDF',
    pdfTitle: 'Export PDF — Rezumat de caz pentru supervizare',
    pdfDescription:
      'Generează un document A4 anonimizat, pregătit pentru ședința de supervizare clinică.',
    pdfIncludePlan: 'Include planul terapeutic',
    pdfIncludeScales: 'Include evoluția scalelor clinice',
    anonymityConfirm:
      'Am verificat că motivul, planul și răspunsurile din protocoale nu conțin nume sau alte date care identifică clientul.',
    pdfGenerate: 'Generează PDF supervizare',
    pdfGenerating: 'Se generează rezumatul PDF…',
    pdfSuccess: 'Rezumatul de caz PDF a fost generat.',
    pdfError: 'Nu am putut genera rezumatul de caz PDF. Încearcă din nou.',
    provisionalBlocked:
      'Exportul PDF de supervizare este disponibil după sincronizarea numărului oficial al dosarului.',
    protocolProvisionalBlocked:
      'Unul dintre protocoalele incluse are încă număr provizoriu. Sincronizează înainte de export.',
    noSessions: 'Nu există încă protocoale finalizate de inclus în rezumat.',
    countLabel: 'Protocoale incluse',
    countAll: 'Toate',
    preview: (sessions: number, scales: number) =>
      `Se includ ${sessions} ${sessions === 1 ? 'protocol' : 'protocoale'} și ${scales} ${scales === 1 ? 'evaluare' : 'evaluări'} pe scale.`,
    priorityHint: 'Ședințele marcate pentru supervizare sunt incluse primele.',
    pdfHeading: 'Rezumat de caz pentru supervizare',
    pdfAnonymous: 'Document anonimizat: fără nume reale și fără date financiare.',
    pdfGeneral: 'Date generale',
    pdfPlan: 'Plan terapeutic',
    pdfProtocols: 'Protocoale incluse',
    pdfScales: 'Evoluția scalelor clinice',
    pdfSession: (no: number, date: string) => `Ședința ${no} · ${date}`,
    pdfMarked: 'Marcat pentru supervizare',
    pdfEmptyField: '—',
    pdfScaleColumns: { date: 'Data', scale: 'Scala', score: 'Scor', severity: 'Severitate' },
  },
  documents: {
    title: 'Documente',
    subtitle: 'Fișiere atașate dosarului, criptate end-to-end pe dispozitiv.',
    quotaTitle: 'Spațiu de stocare utilizat',
    quotaUsage: (usedMb: string, limitMb: number) => `${usedMb} MB din ${limitMb} MB utilizați`,
    quotaWarning: 'Te apropii de limita de 250 MB a contului.',
    quotaExceeded:
      'Spațiul de stocare de 250 MB a fost depășit. Șterge fișiere vechi pentru a încărca altele noi.',
    uploadAction: 'Încarcă document',
    uploading: 'Se criptează și se încarcă…',
    allowedTypesHint: 'Tipuri permise: PDF, PNG, JPEG, WebP, TXT · max. 10 MB / fișier.',
    fileTooLarge: 'Fișierul depășește dimensiunea maximă permisă de 10 MB.',
    unsupportedType: 'Tipul fișierului nu este permis. Încarcă PDF, PNG, JPEG, WebP sau TXT.',
    offlineUploadBlocked: 'Încărcarea documentelor necesită conexiune la internet.',
    listLabel: 'Documente atașate',
    openLabel: (name: string) => 'Deschide ' + name,
    downloadLabel: (name: string) => 'Descarcă ' + name,
    deleteLabel: (name: string) => 'Șterge ' + name,
    pinOffline: 'Păstrează disponibil offline',
    pinnedBadge: 'Disponibil offline',
    offlineUnavailable:
      'Acest document nu este salvat local pentru acces offline. Conectează-te la internet pentru a-l descărca.',
    deleteAction: 'Șterge documentul',
    deleteConfirmTitle: 'Ștergere document',
    deleteConfirmDescription: (name: string) =>
      `Ești sigur că vrei să ștergi definitiv documentul „${name}”?`,
    emptyTitle: 'Nu există documente atașate',
    emptyDescription:
      'Încarcă consimțăminte, evaluări scanate sau fișe de lucru. Fișierele sunt criptate înainte de încărcare.',
    toasts: {
      uploaded: 'Documentul a fost criptat și încărcat.',
      deleted: 'Documentul a fost șters.',
      pinned: 'Documentul a fost salvat pentru acces offline.',
      unpinned: 'Documentul a fost eliminat din cache-ul offline.',
      uploadError: 'Nu am putut încărca documentul. Încearcă din nou.',
      downloadError: 'Nu am putut descărca documentul. Încearcă din nou.',
    },
  },
  reports: {
    title: 'Rapoarte',
    tabs: {
      dashboard: 'Activitate',
      financial: 'Încasări',
    },
    kpi: {
      activeDossiers: 'Dosare active',
      sessionsThisMonth: 'Ședințe luna aceasta',
      cancellationNoShowRate: 'Anulări și neprezentări, 90 de zile',
    },
    charts: {
      sessions12Months: 'Ședințe în ultimele 12 luni',
      revenue12Months: 'Venituri încasate în ultimele 12 luni',
      empty: 'Nu există suficiente date pentru a afișa graficul.',
    },
    sessionsUnit: (n: number) => fmtCount(n, 'ședință', 'ședințe'),
    noRate: 'Fără programări în ultimele 90 de zile',
    rateDetail: (cancelled: number, noShow: number, total: number) =>
      `${cancelled} ${cancelled === 1 ? 'anulată' : 'anulate'} · ${fmtCount(noShow, 'neprezentare', 'neprezentări')} din ${total}`,
    activeDetail: (pauza: number, incheiat: number) =>
      `${pauza} în pauză · ${incheiat} ${incheiat === 1 ? 'încheiat' : 'încheiate'}`,
    revenueTotal: (amount: string) => 'Total 12 luni: ' + amount,
  },
  profile: {
    logoTitle: 'Logo cabinet',
    logoHint: 'Apare pe protocoalele, rezumatele și acordurile PDF. PNG sau JPEG, max. 1 MB.',
    logoUpload: 'Încarcă logo',
    logoReplace: 'Schimbă logo',
    logoRemove: 'Elimină logo',
    logoPreviewAlt: 'Previzualizare logo cabinet',
    logoMaxSizeError: 'Imaginea depășește dimensiunea maximă de 1 MB.',
    logoTypeError: 'Format neacceptat. Încarcă o imagine PNG sau JPEG.',
    logoSavedToast: 'Logoul cabinetului a fost actualizat.',
    logoRemovedToast: 'Logoul cabinetului a fost eliminat.',
    logoUploadError: 'Nu am putut salva logoul. Încearcă din nou.',
  },
} as const;

/**
 * Formats a Romanian count with the official `de` rule:
 * - `1` -> `1 dosar`
 * - `0` -> `0 dosare`
 * - `n % 100 === 0 || n % 100 >= 20` -> `20 de dosare`, `100 de dosare`, `120 de dosare`
 * - otherwise (`2..19`, `101..119`, ...) -> `2 dosare`, `101 dosare`
 */
export function fmtCount(n: number, singular: string, plural: string): string {
  if (n === 1) return `1 ${singular}`;
  if (n === 0) return `0 ${plural}`;
  const mod100 = Math.abs(n) % 100;
  if (mod100 === 0 || mod100 >= 20) {
    return `${n} de ${plural}`;
  }
  return `${n} ${plural}`;
}

/** „a”, „a și b”, „a, b și c”. */
export const listed = (names: readonly string[]): string =>
  names.length < 2
    ? names.join('')
    : names.slice(0, -1).join(', ') + ' și ' + (names[names.length - 1] ?? '');

const BUCHAREST_TZ = 'Europe/Bucharest';

const datePartsFormatter = new Intl.DateTimeFormat('ro-RO', {
  timeZone: BUCHAREST_TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const dateTimePartsFormatter = new Intl.DateTimeFormat('ro-RO', {
  timeZone: BUCHAREST_TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

function extractPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((p) => p.type === type)?.value ?? '';
}

/** Formats a date as `dd.mm.yyyy` in `Europe/Bucharest`. */
export function fmtDate(d: Date | string | number): string {
  const parts = datePartsFormatter.formatToParts(toDate(d));
  const day = extractPart(parts, 'day');
  const month = extractPart(parts, 'month');
  const year = extractPart(parts, 'year');
  return `${day}.${month}.${year}`;
}

/** Formats a date & time as `dd.mm.yyyy, HH:mm` in `Europe/Bucharest`. */
export function fmtDateTime(d: Date | string | number): string {
  const parts = dateTimePartsFormatter.formatToParts(toDate(d));
  const day = extractPart(parts, 'day');
  const month = extractPart(parts, 'month');
  const year = extractPart(parts, 'year');
  const rawHour = extractPart(parts, 'hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = extractPart(parts, 'minute');
  return `${day}.${month}.${year}, ${hour}:${minute}`;
}
