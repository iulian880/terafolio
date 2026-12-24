import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
// Subiectele emailurilor, pentru citirea din Mailpit (SMTP nu poartă eticheta internă).
const SUBJECTS: Record<string, string> = {
  verify: 'Cod de verificare email',
  recovery_kit: 'Kitul tău de recuperare',
  recovery_code: 'Cod pentru recuperarea contului',
};
async function readMailpit(base: string, tag: string, to: string, after: number) {
  const subject = SUBJECTS[tag];
  if (!subject) throw Error('No Mailpit subject for ' + tag);
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const list = (await (await fetch(base + '/api/v1/messages?limit=100')).json()) as {
      messages: { ID: string; Subject: string; Created: string; To: { Address: string }[] }[];
    };
    const hit = list.messages.find(
      (m) =>
        m.Subject.startsWith(subject) &&
        Date.parse(m.Created) >= after - 1000 &&
        m.To.some((r) => r.Address.toLowerCase() === to.toLowerCase()),
    );
    if (hit) {
      const msg = (await (await fetch(base + '/api/v1/message/' + hit.ID)).json()) as {
        Text: string;
      };
      return { text: msg.Text };
    }
    await delay(200);
  }
  throw Error('Missing Mailpit email ' + tag);
}
export async function readMail(tag: string, to: string, after = 0): Promise<{ text: string }> {
  const mailpit = process.env.TERAFOLIO_E2E_MAILPIT;
  if (mailpit) return readMailpit(mailpit.replace(/\/+$/, ''), tag, to, after);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    for (const file of (await readdir('.mail').catch(() => [])).sort().reverse()) {
      if (!file.includes('-' + tag + '-') || Number(file.split('-')[0]) < after) continue;
      try {
        const msg = JSON.parse(await readFile('.mail/' + file, 'utf8'));
        if (msg.to === to && msg.tag === tag) return { text: msg.text };
      } catch {
        continue;
      }
    }
    await delay(50);
  }
  throw Error('Missing local email ' + tag);
}
export function codeFrom(text: string, digits: number) {
  const result = text.match(new RegExp('\\b[0-9]{' + digits + '}\\b'));
  if (!result) throw Error('Missing code');
  return result[0];
}
export function recoveryCodeFrom(text: string) {
  const result = text.match(/\b[A-Z0-9]{4}(?:-[A-Z0-9]{4}){7}\b/);
  if (!result) throw Error('Missing recovery code');
  return result[0];
}
