import type { ErrorCode } from '@dc/shared';

export const t = {
  security: {
    wrongCode: 'Cod de recuperare greșit.',
    recoverHint:
      'Ai nevoie de acces la email, de codul de recuperare din kit și de un cod 2FA sau de rezervă.',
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
    rotate: 'Generează un cod de recuperare nou',
    rotateWarning: 'Codul vechi nu va mai funcționa. Salvează kitul nou în locul celui vechi.',
    backups: 'Regenerează codurile de rezervă',
    backupsWarning:
      'Codurile vechi vor deveni invalide. Introdu codul din aplicația de autentificare.',
    verifyFactor: 'Introdu un cod din aplicația actuală de autentificare sau un cod de rezervă.',
    interrupted:
      'Recuperarea a fost întreruptă pentru că aplicația s-a blocat sau te-ai deconectat în alt tab. Dacă ai trimis deja parola nouă, intră în cont cu ea și generează un cod de recuperare nou din Setări → Securitate. Altfel, începe din nou.',
    totalLoss:
      'Fără parolă, fără codul de recuperare din email sau PDF și fără un dispozitiv autentificat, datele nu pot fi recuperate.',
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
    safety: 'Nu închide aplicația cât timp salvezi.',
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
    progress: (n: number) => 'Pasul ' + n + ' din 6',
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
      'Ți-am trimis codul și prin email. Descarcă documentul și păstrează-l separat de parolă.',
    newKit: 'Generează kitul de recuperare',
    newKitInfo: 'Vei primi un cod pe email și un PDF. Ai nevoie de cod dacă uiți parola.',
    pinAgain: 'Confirmă PIN-ul',
    pinMismatch: 'PIN-urile trebuie să coincidă și să conțină între 4 și 12 cifre.',
    cooldown: (s: number) => 'PIN blocat. Încearcă din nou peste ' + s + ' s.',
    attempts: (n: number) =>
      'PIN incorect. Încercări rămase până la blocare\u00a0—\u00a0' + n + '.',
    firstOffline: 'Ai nevoie de internet pentru prima autentificare pe acest dispozitiv.',
    other: 'Folosește alt cont',
    dirty:
      'Pe acest dispozitiv există modificări nesincronizate. Conectează-te la contul inițial și sincronizează-le înainte de deconectare sau de schimbarea contului.',
    storage:
      'Stocarea locală nu este disponibilă. Verifică permisiunile browserului și spațiul liber.',
    offlinePassword: 'Ai nevoie de internet pentru deblocarea cu parola.',
    pinMode: 'Folosește PIN-ul',
    ready: 'Modificările au fost salvate.',
    refresh: 'Versiune nouă disponibilă',
    update: 'Actualizează',
  },
  kit: {
    title: 'Kit de recuperare — Dosare clienți',
    how: 'Cum recuperezi accesul',
    instructions:
      'În aplicație, alege „Am uitat parola”. Introdu adresa de email, codul primit prin email, codul de recuperare de mai sus și un cod 2FA sau de rezervă. Alege o parolă nouă și salvează noul kit. Acest cod va expira după recuperare.',
    keep: 'Păstrează documentul într-un loc sigur, separat de parolă. Nu trimite codul altei persoane.',
    warning:
      'Fără parolă, fără acest cod și fără un dispozitiv autentificat, datele nu pot fi recuperate.',
  },
  app: {
    name: 'Dosare clienți',
    subtitle: 'Cabinet psihoterapie',
    skipToContent: 'Sari la conținut',
    loading: 'Se încarcă...',
  },
  nav: {
    biblioteca: 'Bibliotecă',
    calendar: 'Calendar',
    financiar: 'Financiar',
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
    not_found: 'Resursa solicitată nu a fost găsită.',
    internal: 'A apărut o eroare internă. Încearcă din nou.',
    network: 'Conexiunea la server nu este disponibilă.',
    unknown: 'A apărut o eroare neașteptată.',
  } satisfies Record<ErrorCode | 'network' | 'unknown', string>,
  auth: {
    loginTitle: 'Autentificare',
    loginSubtitle: 'Accesează seiful criptat al cabinetului.',
    registerTitle: 'Creare cont',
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
    forgotPassword: 'Ai uitat parola? Folosește codul de recuperare',
    lostTotp: 'Ai pierdut accesul la aplicația 2FA?',
    switchToRegister: 'Nu ai cont? Creează unul nou',
    switchToLogin: 'Ai deja cont? Autentifică-te',
  },
  onboarding: {
    title: 'Configurare securitate inițială',
    recoveryStepTitle: 'Kit de recuperare',
    recoveryStepDescription:
      'Salvează codul de recuperare într-un loc sigur. Fără el și fără parolă, datele criptate nu pot fi recuperate.',
    totpStepTitle: 'Autentificare în doi pași (2FA)',
    totpStepDescription:
      'Scanează codul QR cu aplicația de autentificare și confirmă cu un cod de 6 cifre.',
    pinStepTitle: 'PIN de deblocare rapidă',
    pinStepDescription:
      'Alege un PIN de 4–12 cifre pentru deblocare rapidă și offline pe acest dispozitiv.',
    completeAction: 'Finalizează configurarea',
  },
  lock: {
    title: 'Seif blocat',
    subtitle: 'Introdu PIN-ul pentru a debloca datele locale.',
    pinLabel: 'PIN de deblocare',
    unlockButton: 'Deblochează',
    usePassword: 'Deblochează cu parola contului',
    wrongPin: 'PIN incorect.',
    keypad: 'Tastatură PIN',
    erase: 'Șterge',
    eraseLabel: 'Șterge ultima cifră',
    ok: 'OK',
    okLabel: 'OK, deblochează',
    digits: (n: number) => (n === 1 ? '1 cifră introdusă' : n + ' cifre introduse'),
    pinLockedOut: 'Prea multe încercări cu PIN. Deblochează cu parola contului.',
    offlineFirstTitle: 'Prima autentificare necesită conexiune',
    offlineFirstDescription:
      'Pentru a descărca și inițializa seiful criptat pe acest dispozitiv, conectează-te la internet și autentifică-te o dată.',
  },
  recovery: {
    title: 'Recuperare acces cu codul de recuperare',
    subtitle: 'Introdu codul de recuperare din kit și setează o parolă nouă.',
    codeLabel: 'Cod de recuperare',
    submit: 'Resetează parola',
    lostTotpTitle: 'Resetare autentificare în doi pași (2FA)',
    lostTotpSubtitle:
      'Confirmă identitatea cu codul de recuperare și codul de 8 cifre trimis pe email.',
    emailCodeLabel: 'Cod de verificare din email (8 cifre)',
    sendEmailCode: 'Trimite cod pe email',
  },
  settings: {
    title: 'Setări',
    subtitle: 'Preferințe sincronizate criptat și securitatea contului.',
    profileTab: 'Profil',
    securityTab: 'Securitate',
    profileTitle: 'Profil și preferințe',
    profileDescription: 'Datele de profil sunt sincronizate criptat între dispozitivele tale.',
    securityTitle: 'Securitate cont și seif',
    securityDescription: 'Gestionează parola, PIN-ul local, 2FA, kitul de recuperare și sesiunile.',
    therapistName: 'Nume psihoterapeut',
    practiceName: 'Denumire cabinet',
    autoLockLabel: 'Auto-blocare după inactivitate',
    autoLockMinutes: (min: number) => `${min} ${min === 1 ? 'minut' : 'minute'}`,
    themeLabel: 'Temă interfață',
    themeSystem: 'Sistem',
    themeLight: 'Luminos',
    themeDark: 'Întunecat',
    defaultDurationLabel: 'Durată implicită ședință (minute)',
    defaultFeeLabel: 'Onorariu implicit (RON)',
    savedToast: 'Preferințele au fost salvate.',
    changePassword: 'Schimbă parola',
    changePin: 'Schimbă PIN-ul',
    rotateRecovery: 'Generează cod nou de recuperare',
    resetTotp: 'Reconfigurează 2FA',
    sessionsTitle: 'Sesiuni active',
    logout: 'Deconectează-te',
    profileRow: 'Profil și preferințe',
    profileRowHint: 'Nume, cabinet, durată, onorariu, auto-blocare și temă',
    securityRow: 'Securitate, 2FA și PIN',
    securityRowHint: 'Parolă, PIN, autentificare în doi pași și kit de recuperare',
    autosave: 'Se salvează automat și se sincronizează criptat între dispozitivele tale.',
    statusTitle: 'Stare securitate cont',
    statusTotp: 'Autentificare în doi pași',
    statusRecovery: 'Cod de recuperare',
    statusPin: 'PIN pe acest dispozitiv',
    statusCrypto: 'Criptare',
    statusCryptoValue: 'AES-GCM-256, end-to-end',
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
    bannerOfflineTitle: 'Lucrezi offline',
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
      `${fmtCount(total, 'dosar', 'dosare')} • ${todayAppointments} cu programare azi`,
    newClient: '+ Client nou',
    newClientTitle: 'Client nou',
    newClientDescription:
      'Creează un dosar anonimizat. Codul clientului rămâne criptat pe dispozitiv.',
    searchPlaceholder: 'Cod, număr sau motiv…',
    searchLabel: 'Caută dosare',
    clearSearch: 'Șterge căutarea',
    viewShelf: 'Mod Raft',
    viewList: 'Mod Listă',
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
    dossierPrefix: 'Dosar',
    emptyTitle: 'Niciun dosar încă',
    emptyDescription: 'Adaugă primul dosar pentru a începe să lucrezi cu protocoalele de ședință.',
    emptyCta: 'Adaugă primul client',
    emptyFilteredTitle: 'Niciun dosar nu corespunde căutării',
    emptyFilteredDescription: 'Modifică termenul de căutare sau filtrele de status.',
    resetFilters: 'Resetează filtrele',
    selectDossierPrompt: 'Selectează un dosar pentru a-i vedea detaliile.',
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
    createdToast: (label: string) => `Dosarul ${label} a fost creat.`,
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
    },
    newSession: '+ Ședință nouă',
    deleteDossier: 'Șterge dosarul',
    deleteTitle: 'Ștergere definitivă dosar',
    deleteWarning: (label: string, sessionCount: number) =>
      `Ești pe cale să ștergi definitiv dosarul ${label} împreună cu ${fmtCount(sessionCount, 'ședință', 'ședințe')}. Această acțiune nu poate fi anulată.`,
    deleteWarningAll: (label: string, sessionCount: number, appointmentCount: number) =>
      `Ești pe cale să ștergi definitiv dosarul ${label} împreună cu ${fmtCount(sessionCount, 'ședință', 'ședințe')}, plățile asociate și ${fmtCount(appointmentCount, 'programare', 'programări')}. Această acțiune nu poate fi anulată.`,
    deleteExportCsv: 'Exportă CSV-ul financiar înainte',
    deleteCodeLabel: (code: string) => `Tastează codul ${code} pentru a confirma`,
    deleteCodePlaceholder: 'Introdu codul dosarului',
    deleteConfirm: 'Șterge definitiv',
    deletedToast: (label: string) => `Dosarul ${label} a fost șters.`,
    fields: {
      code: 'Cod client',
      codeHint: '1–4 caractere (inițiale sau cod anonimizat, ex. AM)',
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
      noPreview: 'Protocol fără conținut completat.',
    },
  },
  protocol: {
    title: 'PROTOCOL DE ȘEDINȚĂ TERAPEUTICĂ',
    subtitle: (min: number) => `Ședință standard ${min} min`,
    placeholderSubtitle: 'Redactează și arhivează protocolul ședinței terapeutice.',
    numberBoxLabel: 'PROTOCOL Nr.',
    backToDossier: 'Înapoi la dosar',
    notFound: 'Protocolul solicitat nu a fost găsit.',
    focusEnter: 'Mod Focus',
    focusExit: 'Ieși din Mod Focus',
    focusHint: 'Apasă Escape pentru a ieși din Modul Focus.',
    saveAndClose: 'Salvează și închide',
    finalizeAndNext: 'Finalizează și deschide ședința următoare',
    discardedToast: 'Ședința goală a fost eliminată.',
    savedToast: 'Protocolul a fost salvat.',
    finalizedToast: (nextSessionNo: number) =>
      `Ședința a fost finalizată. S-a deschis ședința ${nextSessionNo}.`,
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
    questionPlaceholder: 'Scrie observațiile clinice…',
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
    currentVersion: 'Versiunea curentă',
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
      note: 'Notițe programare',
    },
  },
  command: {
    createError: 'Ședința nu a putut fi creată.',
    trigger: 'Căutare rapidă',
    shortcutHint: 'Ctrl+K',
    title: 'Căutare rapidă și acțiuni',
    placeholder: 'Caută un dosar, un protocol sau o acțiune…',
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
      focusEnter: 'Mod Focus',
      focusExit: 'Ieși din Mod Focus',
      lockNow: 'Blochează acum',
      library: 'Bibliotecă',
      calendar: 'Calendar',
      financial: 'Financiar',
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
    todayBadge: '· Azi',
    prevPeriod: 'Perioada anterioară',
    nextPeriod: 'Perioada următoare',
    newAppointment: '+ Programare',
    newAppointmentTitle: 'Programare nouă',
    editAppointmentTitle: 'Modifică programarea',
    exportIcs: 'Exportă .ics',
    exportIcsTitle: 'Export calendar (.ics)',
    exportIcsPrivacyWarning:
      'Fișierul .ics nu este criptat și conține doar codul anonimizat al clientului, data și ora (fără nume real, notițe clinice sau tarif).',
    exportIcsConfirm: 'Descarcă .ics',
    exportIcsSuccess: 'Fișierul .ics a fost descărcat.',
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
    deleteScopeTitle: 'Ștergere programare recurentă',
    deleteScopeSingle: 'Șterge doar această ocurență',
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
      createProtocol: 'Deschide protocol ședință',
      openDossier: 'Deschide dosarul',
      edit: 'Modifică',
      delete: 'Șterge programarea',
      markConfirmed: 'Confirmă',
      markCompleted: 'Marchează efectuată',
      markCancelled: 'Anulează',
      markNoShow: 'Neprezentare',
    },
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
    subtitle: 'Încasări, restanțe și export contabil pentru ședințele înregistrate.',
    periodLabel: 'Perioadă',
    periods: {
      currentMonth: 'Luna curentă',
      previousMonth: 'Luna anterioară',
      quarter: 'Ultimele 3 luni',
      year: 'Anul curent',
      all: 'Toate',
      custom: 'Interval personalizat',
    },
    dateFrom: 'De la',
    dateTo: 'Până la',
    filterClient: 'Client',
    filterClientAll: 'Toți clienții',
    filterStatus: 'Status plată',
    filterStatusAll: 'Toate',
    filterMethod: 'Metodă plată',
    filterMethodAll: 'Toate',
    kpi: {
      collected: 'Încasat',
      unpaid: 'Restanțe',
      proBono: 'Pro bono',
      sessionsCount: (n: number) => fmtCount(n, 'ședință', 'ședințe'),
    },
    breakdownTitle: 'Defalcare pe metode',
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
    exportCsv: 'Exportă CSV contabilitate',
    exportCsvSuccess: 'Fișierul CSV financiar a fost descărcat.',
    quickMark: {
      markPaid: 'Marchează plătită',
      markUnpaid: 'Marchează neplătită',
      markProBono: 'Marchează pro bono',
      methodLabel: 'Metodă de plată',
    },
    columns: {
      date: 'Data',
      client: 'Client',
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
    exporting: 'Se generează PDF…',
    printAction: 'Printare',
    shareTitle: (protocolNo: string) => `Protocol ${protocolNo}`,
    pageOf: (page: number, total: number) => `Pagina ${page} din ${total}`,
    exportError: 'Nu am putut genera documentul PDF. Încearcă din nou.',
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
