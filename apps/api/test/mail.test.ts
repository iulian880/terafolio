import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileMailer, MemoryMailer } from '../src/mail/mailer.js';
import {
  tplDeviceResetCode,
  tplNewDevice,
  tplPasswordChanged,
  tplRecoveryCode,
  tplRecoveryKit,
  tplTotpLostCode,
  tplTotpLostReminder,
  tplTotpLostRequested,
  tplTotpResetDone,
  tplVerify,
} from '../src/mail/templates.js';

const FORBIDDEN_CEDILLA_RE = /[\u015f\u0163\u015e\u0162]/;
const ACTION_LINK_RE = /https?:\/\/[^\s"]*[?#][^\s"]*(token|code)=/i;

describe('Mail templates & transports', () => {
  it('puts Terafolio in every subject', () => {
    const at = new Date('2026-12-15T10:00:00Z');
    const mails = [
      tplVerify('123456'),
      tplRecoveryKit('ABCD-EFGH'),
      tplRecoveryCode('123456'),
      tplDeviceResetCode('123456'),
      tplPasswordChanged(at),
      tplNewDevice(at, 'Firefox'),
      tplTotpLostCode('123456'),
      tplTotpLostRequested(at),
      tplTotpLostReminder(at, 3),
      tplTotpResetDone(),
    ];
    for (const mail of mails) expect(mail.subject).toMatch(/ — Terafolio$/);
  });

  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it('templates are Romanian, contain the code and no http links with tokens', () => {
    const m = tplVerify('12345678');
    expect(m.subject.length).toBeGreaterThan(0);
    expect(m.text).toContain('12345678');
    expect(m.html).toContain('12345678');
    expect(m.html).not.toMatch(ACTION_LINK_RE);
    expect(m.text).not.toMatch(ACTION_LINK_RE);
    expect(m.text).not.toMatch(FORBIDDEN_CEDILLA_RE);
    expect(m.html).not.toMatch(FORBIDDEN_CEDILLA_RE);
  });

  it('renders all 10 templates in proper Romanian with HTML escaping and no cedillas or action links', () => {
    const at = new Date('2026-05-10T14:30:00.000Z');
    const effectiveAt = new Date('2026-05-17T14:30:00.000Z');
    const xssUa = 'Mozilla/5.0 <script>alert("x")</script> & \'test\'';

    const kit = tplRecoveryKit('ABCD-EFGH-JKLM-NPQR-STVW-XYZ2');
    const newDevice = tplNewDevice(at, xssUa);
    const reminder1 = tplTotpLostReminder(effectiveAt, 1);
    const reminder3 = tplTotpLostReminder(effectiveAt, 3);

    const rendered = [
      tplVerify('87654321'),
      kit,
      tplRecoveryCode('11223344'),
      tplDeviceResetCode('55667788'),
      tplPasswordChanged(at),
      newDevice,
      tplTotpLostCode('99887766'),
      tplTotpLostRequested(effectiveAt),
      reminder1,
      reminder3,
      tplTotpResetDone(),
    ];

    for (const msg of rendered) {
      expect(msg.subject.length).toBeGreaterThan(3);
      expect(msg.text.length).toBeGreaterThan(20);
      expect(msg.html.length).toBeGreaterThan(20);
      expect(msg.subject).not.toMatch(FORBIDDEN_CEDILLA_RE);
      expect(msg.text).not.toMatch(FORBIDDEN_CEDILLA_RE);
      expect(msg.html).not.toMatch(FORBIDDEN_CEDILLA_RE);
      expect(msg.html).not.toMatch(/https?:\/\//i);
      expect(msg.text).not.toMatch(/https?:\/\//i);
    }

    expect(kit.subject).toContain('Kitul tău de recuperare');
    expect(kit.text).toContain('ABCD-EFGH-JKLM-NPQR-STVW-XYZ2');
    expect(kit.html).toContain('ABCD-EFGH-JKLM-NPQR-STVW-XYZ2');
    // Sent only on request, so it says why it came and what to do with it.
    for (const body of [kit.text, kit.html])
      expect(body).toMatch(/ai cerut[^]*șterge acest mesaj[^]*doi pași/);

    expect(newDevice.html).not.toContain('<script>');
    expect(newDevice.html).toContain('&lt;script&gt;');
    expect(newDevice.html).toContain('&amp;');
    expect(newDevice.html).toContain('&#39;test&#39;');

    expect(reminder1.text).toContain('1 zi');
    expect(reminder3.text).toContain('3 zile');
  });

  it('new-device mail strips CR/LF from the User-Agent and truncates it to 200 chars', () => {
    const evil = 'Mozilla/5.0\r\nBcc: attacker@example.test\r\n' + 'x'.repeat(400);
    const m = tplNewDevice(new Date('2026-05-10T14:30:00.000Z'), evil);
    const line = m.text.split('\n').find((l) => l.startsWith('Dispozitiv / navigator: '));
    expect(line).toBeDefined();
    expect(m.text).not.toMatch(/\r/);
    expect(m.text.split('\n').some((l) => l.startsWith('Bcc:'))).toBe(false);
    const ua = (line ?? '').slice('Dispozitiv / navigator: '.length);
    expect(ua.length).toBeLessThanOrEqual(200);
    expect(ua.startsWith('Mozilla/5.0 Bcc: attacker')).toBe(true);
  });

  it('MemoryMailer records and clears messages', async () => {
    const mailer = new MemoryMailer();
    const tpl = tplVerify('12345678');

    await mailer.send({
      to: 'terapeut@exemplu.ro',
      tag: 'verify',
      ...tpl,
    });

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toBe('terapeut@exemplu.ro');
    expect(mailer.sent[0]?.tag).toBe('verify');

    mailer.clear();
    expect(mailer.sent).toHaveLength(0);
  });

  it('FileMailer creates directory and writes one JSON per message', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'dc-file-mailer-'));
    tempDirs.push(base);
    const outDir = path.join(base, 'nested-outbox');
    const mailer = new FileMailer(outDir);
    const tpl = tplVerify('24681357');

    await mailer.send({
      to: 'terapeut@exemplu.ro',
      tag: 'verify',
      ...tpl,
    });

    const files = await readdir(outDir);
    expect(files).toHaveLength(1);
    const fileName = files[0] ?? '';
    expect(fileName).toMatch(/verify/);
    expect(fileName).toMatch(/\.json$/);

    const parsed = JSON.parse(await readFile(path.join(outDir, fileName), 'utf8')) as {
      tag: string;
      to: string;
      text: string;
      html: string;
      subject: string;
    };
    expect(parsed.tag).toBe('verify');
    expect(parsed.to).toBe('terapeut@exemplu.ro');
    expect(parsed.text).toContain('24681357');
    expect(parsed.html).toContain('24681357');
    expect(parsed.subject).toBe(tpl.subject);
  });
});
