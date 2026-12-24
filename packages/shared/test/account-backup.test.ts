import { describe, expect, it } from 'vitest';
import {
  AUDIT_EVENT_TYPES,
  AUDIT_LIST_LIMIT,
  AuditListResponseSchema,
  BACKUP_FORMAT,
  BACKUP_STALE_DAYS,
  BackupFileSchema,
  BackupPayloadSchema,
  DeleteAccountRequestSchema,
  PROFILE_ID,
  SessionInfoSchema,
  b64u,
  backupAad,
  isDeleteConfirmation,
} from '../src/index.js';

const bytes = (n: number) => b64u.encode(new Uint8Array(n).fill(7));

describe('isDeleteConfirmation', () => {
  it.each(['ȘTERG', 'șterg', 'STERG', ' sterg ', '\u015ETERG', 'Șterg'])('accepts %j', (value) => {
    expect(isDeleteConfirmation(value)).toBe(true);
  });
  it.each(['STERGE', '', 'ȘTERG!', 'sterg x', 'DELETE'])('rejects %j', (value) => {
    expect(isDeleteConfirmation(value)).toBe(false);
  });
});

describe('BackupFileSchema', () => {
  const valid = {
    format: BACKUP_FORMAT,
    v: 1,
    kdf: { alg: 'argon2id', m: 65536, t: 3, p: 1 },
    salt: bytes(16),
    iv: bytes(12),
    ct: bytes(64),
  };

  it('accepts a well-formed v1 file', () => {
    expect(BackupFileSchema.parse(valid)).toMatchObject({ format: 'terafolio-backup', v: 1 });
  });

  it('accepts a file saved under the name from before 2026-12-24', () => {
    const old = { ...valid, format: 'dosare-clienti-backup' };
    expect(backupAad(BackupFileSchema.parse(old))).toBe('dosare-clienti-backup/v1');
    expect(backupAad(BackupFileSchema.parse(valid))).toBe('terafolio-backup/v1');
  });

  it('rejects another version, another format, a short IV and missing fields', () => {
    expect(BackupFileSchema.safeParse({ ...valid, v: 2 }).success).toBe(false);
    expect(BackupFileSchema.safeParse({ ...valid, format: 'altceva' }).success).toBe(false);
    expect(BackupFileSchema.safeParse({ ...valid, iv: bytes(11) }).success).toBe(false);
    const missing: Partial<typeof valid> = { ...valid };
    delete missing.ct;
    expect(BackupFileSchema.safeParse(missing).success).toBe(false);
  });

  it('keeps the stale threshold at 30 days', () => {
    expect(BACKUP_STALE_DAYS).toBe(30);
  });
});

describe('BackupPayloadSchema', () => {
  it('accepts records of every kind and document blobs', () => {
    const parsed = BackupPayloadSchema.parse({
      exportedAt: '2026-12-14T10:00:00.000Z',
      records: [
        {
          kind: 'client',
          id: '0193b0c0-0000-7000-8000-000000000001',
          data: { code: 'AB' },
          fields: {},
          conflicts: [],
          deletedHlc: null,
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      blobs: [
        { id: '0193b0c0-0000-7000-8000-000000000002', mime: 'application/pdf', data: bytes(10) },
      ],
    });
    expect(parsed.records).toHaveLength(1);
    expect(parsed.blobs[0]?.mime).toBe('application/pdf');
  });

  it('rejects a record whose id is not a UUID and accepts the fixed profile id', () => {
    const record = (id: string) => ({
      kind: 'client',
      id,
      data: {},
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 2,
    });
    const parse = (id: string) =>
      BackupPayloadSchema.safeParse({
        exportedAt: '2026-12-14T10:00:00.000Z',
        records: [record(id)],
        blobs: [],
      }).success;
    expect(parse('abc')).toBe(false);
    expect(parse('../x')).toBe(false);
    expect(parse(PROFILE_ID)).toBe(true);
  });

  it('rejects an SVG blob and an unknown record kind', () => {
    const base = { exportedAt: '2026-12-14T10:00:00.000Z', records: [], blobs: [] };
    expect(
      BackupPayloadSchema.safeParse({
        ...base,
        blobs: [
          { id: '0193b0c0-0000-7000-8000-000000000002', mime: 'image/svg+xml', data: bytes(4) },
        ],
      }).success,
    ).toBe(false);
    expect(
      BackupPayloadSchema.safeParse({
        ...base,
        records: [
          {
            kind: 'secret',
            id: 'x',
            data: {},
            fields: {},
            conflicts: [],
            deletedHlc: null,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('account contracts', () => {
  const event = {
    type: 'login' as const,
    createdAt: '2026-12-14T10:00:00.000Z',
    ipTrunc: '192.0.2.0',
    userAgent: 'UA',
  };

  it('caps the audit list at 50 events and knows every audit type', () => {
    expect(AUDIT_LIST_LIMIT).toBe(50);
    expect(AUDIT_EVENT_TYPES).toContain('sesiuni_revocate_toate');
    expect(AUDIT_EVENT_TYPES).toContain('cod_recuperare_regenerat');
    expect(AuditListResponseSchema.safeParse({ events: Array(50).fill(event) }).success).toBe(true);
    expect(AuditListResponseSchema.safeParse({ events: Array(51).fill(event) }).success).toBe(
      false,
    );
  });

  it('accepts only 43-character base64url session ids', () => {
    const session = {
      id: 'a'.repeat(43),
      createdAt: '2026-12-14T10:00:00.000Z',
      lastSeenAt: '2026-12-14T10:00:00.000Z',
      ipTrunc: '192.0.2.0',
      userAgent: 'UA',
      current: true,
    };
    expect(SessionInfoSchema.safeParse(session).success).toBe(true);
    expect(SessionInfoSchema.safeParse({ ...session, id: 'a'.repeat(42) }).success).toBe(false);
    expect(SessionInfoSchema.safeParse({ ...session, id: 'a'.repeat(42) + '+' }).success).toBe(
      false,
    );
  });

  it('requires a valid confirmation word to delete the account', () => {
    const authKey = bytes(32);
    expect(DeleteAccountRequestSchema.safeParse({ authKey, confirmation: 'sterg' }).success).toBe(
      true,
    );
    expect(DeleteAccountRequestSchema.safeParse({ authKey, confirmation: 'STERGE' }).success).toBe(
      false,
    );
    expect(
      DeleteAccountRequestSchema.safeParse({ authKey: 'x', confirmation: 'ȘTERG' }).success,
    ).toBe(false);
  });
});
