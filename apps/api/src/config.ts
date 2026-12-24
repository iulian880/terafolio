import { b64u } from '@terafolio/shared';

export type MailTransport = 'smtp' | 'file' | 'memory';

export type Config = {
  nodeEnv: string;
  port: number;
  publicOrigin: string;
  trustProxy: boolean;
  databaseUrl: string;
  migratorUrl?: string;
  appEncryptionKey: Uint8Array;
  serverHmacSecret: Uint8Array;
  minKdfMemory: number;
  mail: {
    transport: MailTransport;
    smtpUrl?: string;
    from: string;
    fileDir?: string;
  };
  webDist: string;
  googleCalendarConfig?: string;
  analyticsOwner?: string;
  analyticsRequire2fa?: boolean;
};

export class ConfigError extends Error {
  public readonly issues: readonly string[];

  constructor(issues: string[]) {
    super(`Configurație invalidă:\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

const DEFAULT_PORT = 8787;
const DEFAULT_MIN_KDF_MEMORY = 65536;
const DEFAULT_MAIL_FROM = 'Terafolio <no-reply@terafolio.local>';
const VALID_TRANSPORTS = new Set<MailTransport>(['smtp', 'file', 'memory']);

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOrigin(raw: string | undefined, errors: string[]): string {
  const val = nonEmpty(raw);
  if (!val) {
    errors.push('PUBLIC_ORIGIN: lipsește');
    return '';
  }
  try {
    const parsed = new URL(val);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== val) {
      errors.push(
        'PUBLIC_ORIGIN: trebuie să fie o origine HTTP/HTTPS validă fără cale (ex. http://localhost:8787)',
      );
      return '';
    }
    return parsed.origin;
  } catch {
    errors.push('PUBLIC_ORIGIN: origine URL invalidă');
    return '';
  }
}

export function parsePostgresUrl(name: string, raw: string | undefined, errors: string[]): string {
  const val = nonEmpty(raw);
  if (!val) {
    errors.push(`${name}: lipsește`);
    return '';
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      errors.push(`${name}: trebuie să fie un URL PostgreSQL valid`);
      return '';
    }
    return val;
  } catch {
    errors.push(`${name}: URL invalid`);
    return '';
  }
}

function parseOptionalPostgresUrl(
  name: string,
  raw: string | undefined,
  errors: string[],
): string | undefined {
  const val = nonEmpty(raw);
  if (!val) {
    return undefined;
  }
  return parsePostgresUrl(name, val, errors);
}

function parseBooleanFlag(name: string, raw: string | undefined, errors: string[]): boolean {
  const val = nonEmpty(raw);
  if (val === undefined) {
    return false;
  }
  const lower = val.toLowerCase();
  if (lower === 'true' || lower === '1') {
    return true;
  }
  if (lower === 'false' || lower === '0') {
    return false;
  }
  errors.push(`${name}: trebuie să fie 'true', 'false', '1' sau '0'`);
  return false;
}

function parseB64u32(name: string, raw: string | undefined, errors: string[]): Uint8Array {
  const val = nonEmpty(raw);
  if (!val) {
    errors.push(`${name}: lipsește`);
    return new Uint8Array(0);
  }
  try {
    const decoded = b64u.decode(val);
    if (decoded.length !== 32) {
      errors.push(`${name}: trebuie să aibă exact 32 de octeți în base64url`);
      return new Uint8Array(0);
    }
    return decoded;
  } catch {
    errors.push(`${name}: valoare base64url invalidă`);
    return new Uint8Array(0);
  }
}

function parsePositiveInt(
  name: string,
  raw: string | undefined,
  fallback: number,
  max: number,
  errors: string[],
): number {
  const val = nonEmpty(raw);
  if (val === undefined) {
    return fallback;
  }
  if (!/^\d+$/.test(val)) {
    errors.push(`${name}: trebuie să fie un număr întreg pozitiv`);
    return fallback;
  }
  const parsed = Number(val);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    errors.push(`${name}: valoare în afara intervalului admis (1..${max})`);
    return fallback;
  }
  return parsed;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const errors: string[] = [];

  const nodeEnv = nonEmpty(env.NODE_ENV) ?? 'development';
  const publicOrigin = parseOrigin(env.PUBLIC_ORIGIN, errors);
  const trustProxy = parseBooleanFlag('TRUST_PROXY', env.TRUST_PROXY, errors);
  const databaseUrl = parsePostgresUrl('DATABASE_URL', env.DATABASE_URL, errors);
  const migratorUrl = parseOptionalPostgresUrl(
    'DATABASE_URL_MIGRATOR',
    env.DATABASE_URL_MIGRATOR,
    errors,
  );
  const appEncryptionKey = parseB64u32('APP_ENCRYPTION_KEY', env.APP_ENCRYPTION_KEY, errors);
  const serverHmacSecret = parseB64u32('SERVER_HMAC_SECRET', env.SERVER_HMAC_SECRET, errors);
  const port = parsePositiveInt('PORT', env.PORT, DEFAULT_PORT, 65535, errors);
  const minKdfMemory = parsePositiveInt(
    'MIN_KDF_MEMORY',
    env.MIN_KDF_MEMORY,
    DEFAULT_MIN_KDF_MEMORY,
    Number.MAX_SAFE_INTEGER,
    errors,
  );

  const rawTransport = nonEmpty(env.MAIL_TRANSPORT) ?? 'smtp';
  let transport: MailTransport = 'smtp';
  let transportValid = false;
  if (VALID_TRANSPORTS.has(rawTransport as MailTransport)) {
    transport = rawTransport as MailTransport;
    transportValid = true;
  } else {
    errors.push("MAIL_TRANSPORT: trebuie să fie 'smtp', 'file' sau 'memory'");
  }

  if (transportValid && nodeEnv === 'production' && transport !== 'smtp') {
    errors.push("MAIL_TRANSPORT: în producție este permis exclusiv 'smtp'");
  }

  const from = nonEmpty(env.MAIL_FROM) ?? DEFAULT_MAIL_FROM;
  const smtpUrl = nonEmpty(env.SMTP_URL);
  const fileDir = nonEmpty(env.MAIL_FILE_DIR);

  if (transportValid && transport === 'smtp') {
    if (!smtpUrl) {
      errors.push('SMTP_URL: lipsește (obligatoriu când MAIL_TRANSPORT=smtp)');
    } else {
      try {
        new URL(smtpUrl);
      } catch {
        errors.push('SMTP_URL: URL invalid');
      }
    }
  } else if (transportValid && transport === 'file' && !fileDir) {
    errors.push('MAIL_FILE_DIR: lipsește (obligatoriu când MAIL_TRANSPORT=file)');
  }

  const webDist = env.WEB_DIST?.trim() ?? '';
  const analyticsRequire2fa = parseBooleanFlag(
    'ANALYTICS_REQUIRE_2FA',
    env.ANALYTICS_REQUIRE_2FA,
    errors,
  );

  if (errors.length > 0) {
    throw new ConfigError(errors);
  }

  const mail: Config['mail'] = {
    transport,
    from,
    ...(smtpUrl !== undefined ? { smtpUrl } : {}),
    ...(fileDir !== undefined ? { fileDir } : {}),
  };

  return {
    nodeEnv,
    port,
    publicOrigin,
    trustProxy,
    databaseUrl,
    ...(migratorUrl !== undefined ? { migratorUrl } : {}),
    appEncryptionKey,
    serverHmacSecret,
    minKdfMemory,
    mail,
    webDist,
    googleCalendarConfig: nonEmpty(env.GOOGLE_CALENDAR_CONFIG),
    analyticsOwner: nonEmpty(env.ANALYTICS_OWNER),
    analyticsRequire2fa,
  };
}
