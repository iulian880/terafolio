import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CLIENT_DEFAULTS,
  CLIENT_FREQUENCIES,
  CLIENT_STATUSES,
  COUNTER_NAMES,
  ClientCodeSchema,
  ClientDataSchema,
  ClientFrequencySchema,
  ClientStatusSchema,
  CounterNameSchema,
  CounterNextResponse,
  CounterReleaseBody,
  CounterReleaseResponse,
  ENTITY_KINDS,
  EntityKindSchema,
  IsoDateSchema,
  LONG_TEXT_FIELDS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  PaymentMethodSchema,
  PaymentStatusSchema,
  SESSION_STATUSES,
  SessionDataSchema,
  SessionRevisionSchema,
  SessionStatusSchema,
  createRecordPayloadSchema,
  formatClientLabel,
  formatDossierNumber,
  formatProtocolNumber,
  isSessionEmpty,
  protocolPdfFilename,
  sessionPreview,
  uuid7,
  type AnyRecordPayload,
  type ClientData,
  type ClientFrequency,
  type ClientStatus,
  type CounterName,
  type EntityDataMap,
  type PaymentMethod,
  type PaymentStatus,
  type ProfileData,
  type RecordPayload,
  type SessionData,
  type SessionRevision,
  type SessionStatus,
} from '../src/index.js';

const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function extractUuid7TimestampMs(id: string): number {
  const hex = id.replace(/-/g, '').slice(0, 12);
  return Number(BigInt(`0x${hex}`));
}

describe('uuid7', () => {
  it('generates valid RFC 9562 UUID v7 matching format and Zod uuid()', () => {
    const id = uuid7();
    expect(id).toMatch(UUID_V7_REGEX);
    expect(z.string().uuid().safeParse(id).success).toBe(true);
  });

  it('encodes the 48-bit millisecond timestamp accurately when advancing', () => {
    const futureTs = Date.now() + 1_000_000;
    const id = uuid7(futureTs);
    expect(id).toMatch(UUID_V7_REGEX);
    expect(extractUuid7TimestampMs(id)).toBe(futureTs);
  });

  it('is strictly monotonically increasing within the same millisecond across 12-bit counter rollover', () => {
    const fixedTs = Date.now() + 2_000_000;
    const count = 5000;
    const ids = Array.from({ length: count }, () => uuid7(fixedTs));

    expect(new Set(ids).size).toBe(count);
    for (let i = 0; i < count; i++) {
      const current = ids[i];
      expect(current).toBeDefined();
      expect(current).toMatch(UUID_V7_REGEX);
      if (i > 0) {
        const previous = ids[i - 1];
        expect(previous).toBeDefined();
        expect((current ?? '') > (previous ?? '')).toBe(true);
      }
    }
    // Since count > 4096, the 12-bit counter must have rolled over and incremented the timestamp.
    const lastId = ids[count - 1];
    expect(lastId).toBeDefined();
    expect(extractUuid7TimestampMs(lastId ?? '')).toBeGreaterThan(fixedTs);
  });

  it('remains strictly monotonically increasing even when clock moves backwards', () => {
    const baseTs = Date.now() + 3_000_000;
    const a = uuid7(baseTs);
    const b = uuid7(baseTs - 10_000);
    const c = uuid7(baseTs - 20_000);

    expect(b > a).toBe(true);
    expect(c > b).toBe(true);
  });

  it('rejects out-of-range or non-finite timestamps', () => {
    expect(() => uuid7(-1)).toThrow(RangeError);
    expect(() => uuid7(Number.NaN)).toThrow(RangeError);
    expect(() => uuid7(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => uuid7(0x1_0000_0000_0000)).toThrow(RangeError);
  });
});

describe('domain/client', () => {
  it('validates client statuses and frequencies', () => {
    expect([...CLIENT_STATUSES]).toEqual(['activ', 'pauza', 'incheiat']);
    for (const status of CLIENT_STATUSES) {
      const parsed: ClientStatus = ClientStatusSchema.parse(status);
      expect(parsed).toBe(status);
    }
    expect(ClientStatusSchema.safeParse('arhivat').success).toBe(false);

    expect([...CLIENT_FREQUENCIES]).toEqual(['saptamanal', 'bilunar', 'lunar', 'la_cerere']);
    for (const freq of CLIENT_FREQUENCIES) {
      const parsed: ClientFrequency = ClientFrequencySchema.parse(freq);
      expect(parsed).toBe(freq);
    }
    expect(ClientFrequencySchema.safeParse('zilnic').success).toBe(false);
  });

  it('ClientCodeSchema trims, uppercases, and enforces 1..4 chars', () => {
    expect(ClientCodeSchema.parse('  ab  ')).toBe('AB');
    expect(ClientCodeSchema.parse('x')).toBe('X');
    expect(ClientCodeSchema.parse('  a1b2  ')).toBe('A1B2');
    expect(ClientCodeSchema.safeParse('').success).toBe(false);
    expect(ClientCodeSchema.safeParse('   ').success).toBe(false);
    expect(ClientCodeSchema.safeParse('abcde').success).toBe(false);
  });

  it('IsoDateSchema validates format and real calendar dates', () => {
    expect(IsoDateSchema.parse('2026-01-01')).toBe('2026-01-01');
    expect(IsoDateSchema.parse('2024-02-29')).toBe('2024-02-29');
    expect(IsoDateSchema.parse('2000-02-29')).toBe('2000-02-29');
    expect(IsoDateSchema.parse('2026-12-31')).toBe('2026-12-31');

    // Invalid calendar dates
    expect(IsoDateSchema.safeParse('2026-02-31').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(IsoDateSchema.safeParse('1900-02-29').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-04-31').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-00-10').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-01-00').success).toBe(false);

    // Invalid format
    expect(IsoDateSchema.safeParse('2026-1-01').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026/01/01').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-01-01T00:00:00Z').success).toBe(false);
  });

  it('ClientDataSchema validates defaults + required fields and enforces all bounds', () => {
    const validClient: ClientData = {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'ab',
      startDate: '2026-05-15',
    };
    const parsed = ClientDataSchema.parse(validClient);
    expect(parsed.code).toBe('AB');
    expect(parsed.status).toBe('activ');
    expect(parsed.frequency).toBe('saptamanal');
    expect(parsed.age).toBeNull();
    expect(parsed.fee).toBe(0);
    expect(parsed.pinned).toBe(false);
    expect(parsed.supervision).toBe(false);

    expect(ClientDataSchema.safeParse({ ...validClient, number: 0 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, number: 1.5 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, age: 1 }).success).toBe(true);
    expect(ClientDataSchema.safeParse({ ...validClient, age: 120 }).success).toBe(true);
    expect(ClientDataSchema.safeParse({ ...validClient, age: 0 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, age: 121 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, age: 25.5 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, fee: -1 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, fee: 100000 }).success).toBe(true);
    expect(ClientDataSchema.safeParse({ ...validClient, fee: 100001 }).success).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, reason: 'a'.repeat(2001) }).success).toBe(
      false,
    );
    expect(ClientDataSchema.safeParse({ ...validClient, notes: 'a'.repeat(20001) }).success).toBe(
      false,
    );
    expect(
      ClientDataSchema.safeParse({ ...validClient, planGoals: 'a'.repeat(10001) }).success,
    ).toBe(false);
    expect(
      ClientDataSchema.safeParse({ ...validClient, planApproach: 'a'.repeat(10001) }).success,
    ).toBe(false);
    expect(
      ClientDataSchema.safeParse({ ...validClient, planEvolution: 'a'.repeat(10001) }).success,
    ).toBe(false);
    expect(
      ClientDataSchema.safeParse({ ...validClient, planFollowUp: 'a'.repeat(10001) }).success,
    ).toBe(false);
    expect(ClientDataSchema.safeParse({ ...validClient, startDate: '2026-02-31' }).success).toBe(
      false,
    );
  });

  it('formats dossier number and client label correctly', () => {
    expect(formatDossierNumber(1)).toBe('#001');
    expect(formatDossierNumber(42)).toBe('#042');
    expect(formatDossierNumber(999)).toBe('#999');
    expect(formatDossierNumber(1000)).toBe('#1000');

    expect(formatClientLabel(1, ' ab ')).toBe('#001 · AB');
    expect(formatClientLabel(42, 'mp')).toBe('#042 · MP');
    expect(formatClientLabel(1000, 'abcd')).toBe('#1000 · ABCD');
  });
});

describe('domain/session', () => {
  function makeValidRevision(): SessionRevision {
    return {
      id: uuid7(),
      savedAt: 1700000000000,
      deviceId: 'device-01',
      date: '2026-05-15',
      q1: 'Răspuns 1',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
    };
  }

  function makeValidSession(): SessionData {
    return {
      clientId: uuid7(),
      protocolNo: 14,
      protocolProvisional: false,
      sessionNo: 3,
      date: '2026-05-15',
      durationMin: 50,
      therapistName: 'Dr. Ana Popescu',
      clientLabel: '#001 · AB',
      q1: 'Obiectiv ședință',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      status: 'in_lucru',
      finalizedAt: null,
      editedAfterFinalizeAt: null,
      revisions: [makeValidRevision()],
      supervision: false,
      paymentStatus: 'neplatita',
      paymentMethod: null,
      paymentAmount: 250,
      appointmentId: null,
    };
  }

  it('validates session enums', () => {
    expect([...SESSION_STATUSES]).toEqual(['in_lucru', 'finalizata']);
    for (const s of SESSION_STATUSES) {
      const parsed: SessionStatus = SessionStatusSchema.parse(s);
      expect(parsed).toBe(s);
    }
    expect(SessionStatusSchema.safeParse('stearsa').success).toBe(false);

    expect([...PAYMENT_STATUSES]).toEqual(['platita', 'neplatita', 'pro_bono']);
    for (const p of PAYMENT_STATUSES) {
      const parsed: PaymentStatus = PaymentStatusSchema.parse(p);
      expect(parsed).toBe(p);
    }
    expect(PaymentStatusSchema.safeParse('anulata').success).toBe(false);

    expect([...PAYMENT_METHODS]).toEqual(['cash', 'card', 'transfer']);
    for (const m of PAYMENT_METHODS) {
      const parsed: PaymentMethod = PaymentMethodSchema.parse(m);
      expect(parsed).toBe(m);
    }
    expect(PaymentMethodSchema.safeParse('crypto').success).toBe(false);
  });

  it('validates SessionRevisionSchema and rejects invalid values', () => {
    const validRevision = makeValidRevision();
    expect(SessionRevisionSchema.parse(validRevision)).toEqual(validRevision);
    expect(SessionRevisionSchema.safeParse({ ...validRevision, id: 'not-uuid' }).success).toBe(
      false,
    );
    expect(SessionRevisionSchema.safeParse({ ...validRevision, savedAt: -1 }).success).toBe(false);
    expect(SessionRevisionSchema.safeParse({ ...validRevision, deviceId: '' }).success).toBe(false);
    expect(
      SessionRevisionSchema.safeParse({ ...validRevision, deviceId: 'd'.repeat(129) }).success,
    ).toBe(false);
    expect(SessionRevisionSchema.safeParse({ ...validRevision, date: '2026-02-30' }).success).toBe(
      false,
    );
    expect(
      SessionRevisionSchema.safeParse({ ...validRevision, q5: 'x'.repeat(20001) }).success,
    ).toBe(false);
  });

  it('validates SessionDataSchema and enforces bounds', () => {
    const validSession = makeValidSession();
    expect(SessionDataSchema.parse(validSession)).toEqual(validSession);

    const finalizedSession: SessionData = {
      ...validSession,
      status: 'finalizata',
      finalizedAt: 1700000001000,
      editedAfterFinalizeAt: 1700000002000,
      paymentStatus: 'platita',
      paymentMethod: 'card',
      appointmentId: uuid7(),
    };
    expect(SessionDataSchema.parse(finalizedSession)).toEqual(finalizedSession);

    expect(SessionDataSchema.safeParse({ ...validSession, clientId: 'bad' }).success).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, protocolNo: 0 }).success).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, sessionNo: 0 }).success).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, durationMin: 9 }).success).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, durationMin: 241 }).success).toBe(false);
    expect(
      SessionDataSchema.safeParse({ ...validSession, therapistName: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(
      SessionDataSchema.safeParse({ ...validSession, clientLabel: 'a'.repeat(33) }).success,
    ).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, q1: 'x'.repeat(20001) }).success).toBe(
      false,
    );
    expect(SessionDataSchema.safeParse({ ...validSession, finalizedAt: -1 }).success).toBe(false);
    expect(
      SessionDataSchema.safeParse({ ...validSession, editedAfterFinalizeAt: -1 }).success,
    ).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, paymentAmount: -1 }).success).toBe(false);
    expect(SessionDataSchema.safeParse({ ...validSession, paymentAmount: 100001 }).success).toBe(
      false,
    );
    expect(SessionDataSchema.safeParse({ ...validSession, appointmentId: 'bad' }).success).toBe(
      false,
    );
  });

  it('formatProtocolNumber pads to 4 digits without truncating larger numbers', () => {
    expect(formatProtocolNumber(1)).toBe('0001');
    expect(formatProtocolNumber(14)).toBe('0014');
    expect(formatProtocolNumber(9999)).toBe('9999');
    expect(formatProtocolNumber(10000)).toBe('10000');
  });

  it('isSessionEmpty checks trimmed q1..q5', () => {
    expect(isSessionEmpty({ q1: '', q2: '   ', q3: '\n\t', q4: '', q5: ' ' })).toBe(true);
    expect(isSessionEmpty({ q1: '', q2: '', q3: '', q4: '', q5: '  notă  ' })).toBe(false);
    expect(isSessionEmpty({ q1: 'text', q2: '', q3: '', q4: '', q5: '' })).toBe(false);
  });

  it('sessionPreview picks first non-empty field, collapses whitespace, and truncates cleanly', () => {
    expect(sessionPreview({ q1: ' ', q2: '\n', q3: '', q4: '\t', q5: '' })).toBe('');

    expect(
      sessionPreview({
        q1: '   ',
        q2: '  Primul\n\ttext   cu   spații  ',
        q3: 'Al doilea',
        q4: '',
        q5: '',
      }),
    ).toBe('Primul text cu spații');

    // Exact boundary: no ellipsis
    expect(sessionPreview({ q1: '12345', q2: '', q3: '', q4: '', q5: '' }, 5)).toBe('12345');

    // Exceeds maxLen: maxLen - 1 chars + ellipsis
    expect(sessionPreview({ q1: 'abcdef', q2: '', q3: '', q4: '', q5: '' }, 5)).toBe('abcd…');

    // Trailing space before ellipsis must be stripped
    expect(sessionPreview({ q1: 'abc def ghi', q2: '', q3: '', q4: '', q5: '' }, 5)).toBe('abc…');

    // Default maxLen = 140
    const longText = 'a'.repeat(160);
    const preview = sessionPreview({ q1: longText, q2: '', q3: '', q4: '', q5: '' });
    expect(preview.length).toBe(140);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('protocolPdfFilename sanitizes code and falls back to CLIENT', () => {
    expect(protocolPdfFilename(14, ' ab ', 3)).toBe('Protocol-0014-AB-sed3.pdf');
    expect(protocolPdfFilename(1, 'A-B/1_2', 1)).toBe('Protocol-0001-AB12-sed1.pdf');
    expect(protocolPdfFilename(5, '---', 2)).toBe('Protocol-0005-CLIENT-sed2.pdf');
    expect(protocolPdfFilename(5, '   ', 2)).toBe('Protocol-0005-CLIENT-sed2.pdf');
    expect(protocolPdfFilename(10000, 'șț', 12)).toBe('Protocol-10000-CLIENT-sed12.pdf');
  });
});

describe('domain/record stage 2 extensions', () => {
  it('exposes expanded ENTITY_KINDS and LONG_TEXT_FIELDS', () => {
    expect([...ENTITY_KINDS]).toEqual([
      'profile',
      'client',
      'session',
      'appointment',
      'scale',
      'document',
      'receipt',
    ]);
    expect(EntityKindSchema.parse('profile')).toBe('profile');
    expect(EntityKindSchema.parse('client')).toBe('client');
    expect(EntityKindSchema.parse('session')).toBe('session');
    expect(EntityKindSchema.parse('appointment')).toBe('appointment');
    expect(EntityKindSchema.parse('scale')).toBe('scale');
    expect(EntityKindSchema.parse('document')).toBe('document');
    expect(EntityKindSchema.safeParse('unknown').success).toBe(false);

    expect(LONG_TEXT_FIELDS.profile).toEqual([]);
    expect(LONG_TEXT_FIELDS.client).toEqual([
      'worksheet',
      'notes',
      'planGoals',
      'planApproach',
      'planEvolution',
      'planFollowUp',
    ]);
    expect(LONG_TEXT_FIELDS.session).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'noteDraft']);
    expect(LONG_TEXT_FIELDS.appointment).toEqual(['note']);
    expect(LONG_TEXT_FIELDS.scale).toEqual([]);
    expect(LONG_TEXT_FIELDS.document).toEqual([]);
  });

  it('supports backward-compatible single-arg RecordPayload and narrowed AnyRecordPayload', () => {
    const legacyProfile: RecordPayload<ProfileData> = {
      kind: 'profile',
      id: PROFILE_ID,
      data: PROFILE_DEFAULTS,
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const clientRecord: RecordPayload<EntityDataMap['client'], 'client'> = {
      kind: 'client',
      id: uuid7(),
      data: {
        ...CLIENT_DEFAULTS,
        number: 1,
        numberProvisional: false,
        code: 'AB',
        startDate: '2026-05-15',
      },
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const unionRecord: AnyRecordPayload = clientRecord;
    expect(unionRecord.kind).toBe('client');
    expect(legacyProfile.kind).toBe('profile');

    const ClientRecordSchema = createRecordPayloadSchema(ClientDataSchema);
    expect(ClientRecordSchema.parse(clientRecord)).toEqual(clientRecord);
  });
});

describe('api/counters', () => {
  it('validates COUNTER_NAMES and counter request/response schemas', () => {
    expect([...COUNTER_NAMES]).toEqual(['client', 'protocol', 'receipt']);
    for (const name of COUNTER_NAMES) {
      const parsed: CounterName = CounterNameSchema.parse(name);
      expect(parsed).toBe(name);
    }
    expect(CounterNameSchema.safeParse('session').success).toBe(false);

    expect(CounterNextResponse.parse({ value: 1 })).toEqual({ value: 1 });
    expect(CounterNextResponse.safeParse({ value: 0 }).success).toBe(false);
    expect(CounterNextResponse.safeParse({ value: -1 }).success).toBe(false);
    expect(CounterNextResponse.safeParse({ value: 1.5 }).success).toBe(false);

    const allocationId = uuid7();
    expect(CounterReleaseBody.parse({ value: 42, allocationId })).toEqual({
      value: 42,
      allocationId,
    });
    expect(CounterReleaseBody.safeParse({ value: 42 }).success).toBe(false);
    expect(CounterReleaseBody.safeParse({ value: 2147483648, allocationId }).success).toBe(false);
    expect(CounterReleaseBody.safeParse({ value: 0, allocationId }).success).toBe(false);
    expect(CounterReleaseBody.safeParse({ value: 2.5, allocationId }).success).toBe(false);

    expect(CounterReleaseResponse.parse({ released: true, value: 0 })).toEqual({
      released: true,
      value: 0,
    });
    expect(CounterReleaseResponse.parse({ released: false, value: 5 })).toEqual({
      released: false,
      value: 5,
    });
    expect(CounterReleaseResponse.safeParse({ released: true, value: -1 }).success).toBe(false);
    expect(CounterReleaseResponse.safeParse({ released: 'yes', value: 0 }).success).toBe(false);
  });
});
