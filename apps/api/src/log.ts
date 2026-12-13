const SECRET_KEY_RE =
  /authkey|recovery|code|token|password|secret|cookie|dekproof|wrapped|envelope|totp/i;
const PG_SQLSTATE_RE = /^[0-9A-Z]{5}$/;

export function extractSqlState(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const directCode = (err as { code?: unknown }).code;
  if (typeof directCode === 'string' && PG_SQLSTATE_RE.test(directCode)) {
    return directCode;
  }
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string' && PG_SQLSTATE_RE.test(causeCode)) {
      return causeCode;
    }
  }
  return undefined;
}

function redactInner(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  const valueType = typeof value;
  if (valueType === 'boolean' || valueType === 'number' || valueType === 'string') {
    return value;
  }
  if (valueType === 'bigint') {
    return value.toString();
  }
  if (valueType !== 'object') {
    return undefined;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (value instanceof Uint8Array) {
    return '[redacted-bytes]';
  }

  if (value instanceof Error) {
    const sqlState = extractSqlState(value);
    return sqlState ? { name: value.name, sqlState } : { name: value.name };
  }

  const obj = value as object;
  if (seen.has(obj)) {
    return '[Circular]';
  }

  seen.add(obj);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactInner(item, seen));
    }

    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(key)) {
        continue;
      }
      const redacted = redactInner(entry, seen);
      if (redacted !== undefined) {
        out[key] = redacted;
      }
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}

export function redact(value: unknown): unknown {
  return redactInner(value, new WeakSet<object>());
}

export function log(event: string, fields?: Record<string, unknown>): void {
  const redactedFields =
    fields !== undefined ? (redact(fields) as Record<string, unknown>) : undefined;
  const ts = new Date().toISOString();

  const entry: Record<string, unknown> = {
    ts,
    event,
    ...(redactedFields ?? {}),
  };
  entry.ts = ts;
  entry.event = event;

  process.stdout.write(`${JSON.stringify(entry)}\n`);
}
