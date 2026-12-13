import type { ErrorCode } from '@dc/shared';

export const t = {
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
    setari: 'Setări',
    collapseSidebar: 'Restrânge meniul lateral',
    expandSidebar: 'Extinde meniul lateral',
    lockNow: 'Blochează acum',
    mainNavLabel: 'Navigație principală',
    mobileNavLabel: 'Bara de navigare',
  },
  common: {
    save: 'Salvează',
    saving: 'Se salvează...',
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
  },
  sync: {
    failedSave: 'Modificările nu au putut fi salvate pe acest dispozitiv. Nu închide aplicația.',
    synced: 'Sincronizat',
    syncing: 'Se sincronizează...',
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
} as const;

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
