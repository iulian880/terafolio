export type RenderedMail = {
  subject: string;
  text: string;
  html: string;
};

const APP_NAME = 'Terafolio';

const dateFormatter = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDateUtc(date: Date): string {
  return `${dateFormatter.format(date)} UTC`;
}

function wrapHtml(title: string, bodyHtml: string): string {
  return [
    '<!doctype html>',
    '<html lang="ro">',
    '<head><meta charset="utf-8"><title>' + escapeHtml(title) + '</title></head>',
    '<body>',
    `<h1>${escapeHtml(title)}</h1>`,
    bodyHtml,
    `<p><small>${escapeHtml(APP_NAME)} — mesaj automat de securitate. Nu conține linkuri de acțiune.</small></p>`,
    '</body>',
    '</html>',
  ].join('\n');
}

export function tplVerify(code: string): RenderedMail {
  const subject = `Cod de verificare email — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    'Codul tău de verificare a adresei de email este:',
    '',
    code,
    '',
    'Introdu acest cod direct în aplicație pentru a finaliza verificarea.',
    'Dacă nu ai solicitat acest cod, poți ignora acest mesaj.',
  ].join('\n');

  const html = wrapHtml(
    'Verificare adresă de email',
    `<p>Codul tău de verificare a adresei de email este:</p><p><strong><code>${escapeHtml(code)}</code></strong></p><p>Introdu acest cod direct în aplicație pentru a finaliza verificarea. Dacă nu ai solicitat acest cod, poți ignora acest mesaj.</p>`,
  );

  return { subject, text, html };
}

export function tplRecoveryKit(display: string): RenderedMail {
  const subject = `Kitul tău de recuperare — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    `Primești codul de recuperare al contului ${APP_NAME} pentru că ai cerut să îl trimitem și pe email:`,
    '',
    display,
    '',
    'Păstrează codul într-un loc sigur, separat de parolă (de exemplu tipărit sau într-un manager de parole), apoi șterge acest mesaj.',
    'Dacă nu folosești autentificarea în doi pași, cine îți poate citi emailul poate deschide contul cu acest cod.',
    'Fără parolă, fără acest cod și fără un dispozitiv autentificat, datele criptate nu pot fi recuperate.',
  ].join('\n');

  const html = wrapHtml(
    'Kitul tău de recuperare',
    `<p>Primești codul de recuperare al contului ${escapeHtml(APP_NAME)} pentru că ai cerut să îl trimitem și pe email:</p><pre><strong>${escapeHtml(display)}</strong></pre><p>Păstrează codul într-un loc sigur, separat de parolă, apoi șterge acest mesaj.</p><p>Dacă nu folosești autentificarea în doi pași, cine îți poate citi emailul poate deschide contul cu acest cod. Fără parolă, fără acest cod și fără un dispozitiv autentificat, datele criptate nu pot fi recuperate.</p>`,
  );

  return { subject, text, html };
}

export function tplRecoveryCode(code: string): RenderedMail {
  const subject = `Cod pentru recuperarea contului — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    'A fost solicitată recuperarea accesului la contul tău.',
    'Codul de confirmare este:',
    '',
    code,
    '',
    'Introdu acest cod direct în aplicație împreună cu codul de recuperare din kit.',
    'Dacă nu ai inițiat această operațiune, ignoră acest mesaj și verifică securitatea contului.',
  ].join('\n');

  const html = wrapHtml(
    'Cod pentru recuperarea contului',
    `<p>A fost solicitată recuperarea accesului la contul tău. Codul de confirmare este:</p><p><strong><code>${escapeHtml(code)}</code></strong></p><p>Introdu acest cod direct în aplicație împreună cu codul de recuperare din kit. Dacă nu ai inițiat această operațiune, ignoră acest mesaj.</p>`,
  );

  return { subject, text, html };
}

export function tplDeviceResetCode(code: string): RenderedMail {
  const subject = `Cod pentru resetarea dispozitivului — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    'A fost solicitată resetarea accesului de pe un dispozitiv pentru contul tău.',
    'Codul de confirmare este:',
    '',
    code,
    '',
    'Introdu acest cod direct în aplicație pentru a continua.',
    'Dacă nu ai solicitat această acțiune, poți ignora acest mesaj.',
  ].join('\n');

  const html = wrapHtml(
    'Cod pentru resetarea dispozitivului',
    `<p>A fost solicitată resetarea accesului de pe un dispozitiv pentru contul tău. Codul de confirmare este:</p><p><strong><code>${escapeHtml(code)}</code></strong></p><p>Introdu acest cod direct în aplicație pentru a continua. Dacă nu ai solicitat această acțiune, poți ignora acest mesaj.</p>`,
  );

  return { subject, text, html };
}

export function tplPasswordChanged(at: Date): RenderedMail {
  const formatted = formatDateUtc(at);
  const subject = `Parola contului a fost schimbată — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    `Parola contului tău ${APP_NAME} a fost schimbată la data de ${formatted}.`,
    'Toate celelalte sesiuni active au fost deconectate din motive de securitate.',
    'Dacă nu recunoști această acțiune, schimbă parola imediat și verifică dispozitivele conectate din aplicație.',
  ].join('\n');

  const html = wrapHtml(
    'Parola contului a fost schimbată',
    `<p>Parola contului tău ${escapeHtml(APP_NAME)} a fost schimbată la data de <strong>${escapeHtml(formatted)}</strong>.</p><p>Toate celelalte sesiuni active au fost deconectate din motive de securitate. Dacă nu recunoști această acțiune, schimbă parola imediat din aplicație.</p>`,
  );

  return { subject, text, html };
}

const MAX_UA_CHARS = 200;

/** C0 controls (incl. CR/LF), DEL and the Unicode line/paragraph separators. */
function isLineBreakOrControl(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029;
}

export function tplNewDevice(at: Date, ua: string): RenderedMail {
  const formatted = formatDateUtc(at);
  const safeUaText =
    Array.from(ua, (ch) => (isLineBreakOrControl(ch) ? ' ' : ch))
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_UA_CHARS)
      .trim() || 'Dispozitiv necunoscut';
  const subject = `Conectare nouă în cont — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    `A fost înregistrată o conectare de pe un dispozitiv nou la data de ${formatted}.`,
    `Dispozitiv / navigator: ${safeUaText}`,
    '',
    'Dacă nu recunoști această conectare, deschide aplicația, revocă sesiunile active și schimbă parola.',
  ].join('\n');

  const html = wrapHtml(
    'Conectare nouă în cont',
    `<p>A fost înregistrată o conectare de pe un dispozitiv nou la data de <strong>${escapeHtml(formatted)}</strong>.</p><p>Dispozitiv / navigator: <code>${escapeHtml(safeUaText)}</code></p><p>Dacă nu recunoști această conectare, deschide aplicația, revocă sesiunile active și schimbă parola.</p>`,
  );

  return { subject, text, html };
}

export function tplTotpLostCode(code: string): RenderedMail {
  const subject = `Cod pentru resetarea autentificării în doi pași — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    'A fost solicitată inițierea resetării autentificării în doi pași (2FA) pentru contul tău.',
    'Codul de confirmare este:',
    '',
    code,
    '',
    'Introdu acest cod direct în aplicație pentru a confirma cererea.',
    'Dacă nu ai inițiat această cerere, ignoră acest mesaj și verifică securitatea contului.',
  ].join('\n');

  const html = wrapHtml(
    'Resetare autentificare în doi pași',
    `<p>A fost solicitată inițierea resetării autentificării în doi pași (2FA) pentru contul tău. Codul de confirmare este:</p><p><strong><code>${escapeHtml(code)}</code></strong></p><p>Introdu acest cod direct în aplicație pentru a confirma cererea. Dacă nu ai inițiat această cerere, ignoră acest mesaj.</p>`,
  );

  return { subject, text, html };
}

export function tplTotpLostRequested(effectiveAt: Date): RenderedMail {
  const formatted = formatDateUtc(effectiveAt);
  const subject = `Cerere de resetare 2FA înregistrată — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    'A fost înregistrată o cerere de resetare a autentificării în doi pași (2FA) pentru contul tău.',
    `Resetarea va deveni efectivă la data de ${formatted}.`,
    '',
    'Dacă nu ai solicitat această operațiune, autentifică-te în aplicație și anulează cererea înainte de acest termen.',
  ].join('\n');

  const html = wrapHtml(
    'Cerere de resetare 2FA înregistrată',
    `<p>A fost înregistrată o cerere de resetare a autentificării în doi pași (2FA) pentru contul tău.</p><p>Resetarea va deveni efectivă la data de <strong>${escapeHtml(formatted)}</strong>.</p><p>Dacă nu ai solicitat această operațiune, autentifică-te în aplicație și anulează cererea înainte de acest termen.</p>`,
  );

  return { subject, text, html };
}

export function tplTotpLostReminder(effectiveAt: Date, daysLeft: number): RenderedMail {
  const formatted = formatDateUtc(effectiveAt);
  const daysLabel = daysLeft === 1 ? '1 zi' : `${daysLeft} zile`;
  const subject = `Memento: resetare 2FA în ${daysLabel} — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    `Cererea de resetare a autentificării în doi pași (2FA) pentru contul tău va deveni efectivă în ${daysLabel}, la data de ${formatted}.`,
    '',
    'Dacă nu ai solicitat această resetare, deschide aplicația și anulează cererea imediat.',
  ].join('\n');

  const html = wrapHtml(
    'Memento resetare 2FA',
    `<p>Cererea de resetare a autentificării în doi pași (2FA) pentru contul tău va deveni efectivă în <strong>${escapeHtml(daysLabel)}</strong>, la data de <strong>${escapeHtml(formatted)}</strong>.</p><p>Dacă nu ai solicitat această resetare, deschide aplicația și anulează cererea imediat.</p>`,
  );

  return { subject, text, html };
}

export function tplTotpResetDone(): RenderedMail {
  const subject = `Autentificarea în doi pași (2FA) a fost resetată — ${APP_NAME}`;
  const text = [
    'Bună,',
    '',
    `Autentificarea în doi pași (2FA) pentru contul tău ${APP_NAME} a fost resetată.`,
    'La următoarea conectare din aplicație va trebui să configurezi o nouă aplicație de autentificare.',
    'Dacă nu recunoști această modificare, schimbă parola imediat și verifică sesiunile active.',
  ].join('\n');

  const html = wrapHtml(
    'Autentificarea în doi pași a fost resetată',
    `<p>Autentificarea în doi pași (2FA) pentru contul tău ${escapeHtml(APP_NAME)} a fost resetată.</p><p>La următoarea conectare din aplicație va trebui să configurezi o nouă aplicație de autentificare. Dacă nu recunoști această modificare, schimbă parola imediat.</p>`,
  );

  return { subject, text, html };
}
