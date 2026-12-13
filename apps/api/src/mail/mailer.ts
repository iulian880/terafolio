import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Config } from '../config.js';

export type MailTag =
  | 'verify'
  | 'recovery_kit'
  | 'recovery_code'
  | 'device_reset_code'
  | 'password_changed'
  | 'new_device'
  | 'totp_lost_code'
  | 'totp_lost_requested'
  | 'totp_lost_reminder'
  | 'totp_reset_done';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  tag: MailTag;
};

export interface Mailer {
  send(m: MailMessage): Promise<void>;
}

export class MemoryMailer implements Mailer {
  public readonly sent: MailMessage[] = [];

  async send(m: MailMessage): Promise<void> {
    this.sent.push({ ...m });
  }

  clear(): void {
    this.sent.length = 0;
  }
}

export class FileMailer implements Mailer {
  private seq = 0;

  constructor(private readonly dir: string) {}

  async send(m: MailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const ts = Date.now();
    const seq = String(++this.seq).padStart(4, '0');
    const sanitizedTo = m.to.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'recipient';
    const fileName = `${ts}-${seq}-${m.tag}-${sanitizedTo}.json`;
    const content = JSON.stringify(
      {
        ...m,
        sentAt: new Date(ts).toISOString(),
      },
      null,
      2,
    );
    await writeFile(path.join(this.dir, fileName), content, 'utf8');
  }
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(url);
  }

  async send(m: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: m.to,
      subject: m.subject,
      text: m.text,
      html: m.html,
    });
  }

  close(): void {
    this.transport.close();
  }
}

export function createMailer(mailConfig: Config['mail']): Mailer {
  if (mailConfig.transport === 'memory') {
    return new MemoryMailer();
  }
  if (mailConfig.transport === 'file') {
    if (!mailConfig.fileDir) {
      throw new Error('MAIL_FILE_DIR lipsește pentru transportul file');
    }
    return new FileMailer(mailConfig.fileDir);
  }
  if (!mailConfig.smtpUrl) {
    throw new Error('SMTP_URL lipsește pentru transportul smtp');
  }
  return new SmtpMailer(mailConfig.smtpUrl, mailConfig.from);
}
