import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_LOGO_MIMES,
  BlobPutResponse,
  BlobQuotaResponse,
  DocumentDataSchema,
  DocumentMimeSchema,
  ENTITY_KINDS,
  EntityKindSchema,
  GAD7_INSTRUCTION,
  GAD7_ITEMS,
  GAD7_TITLE,
  LOCAL_BLOB_CACHE_MAX_BYTES,
  LONG_TEXT_FIELDS,
  LogoMimeSchema,
  MAX_DOCUMENT_BYTES,
  MAX_LOGO_BYTES,
  PFIZER_SCALE_LICENSE,
  PHQ9_DIFFICULTY_OPTIONS,
  PHQ9_DIFFICULTY_QUESTION,
  PHQ9_INSTRUCTION,
  PHQ9_ITEMS,
  PHQ9_TITLE,
  PHQ_GAD_ANSWER_OPTIONS,
  PROFILE_DEFAULTS,
  ProfileDataSchema,
  QUESTION_SCALES,
  SCALE_FORMS,
  SCALE_KINDS,
  SCALE_SEVERITIES,
  STRES10_QUESTION,
  STRES10_TITLE,
  ScaleKindSchema,
  ScaleResultDataSchema,
  aadBlob,
  detectSafeFileMime,
  hasValidAnswers,
  hasRiskSignal,
  scaleMax,
  scaleOptions,
  scaleSeverity,
  scoreScale,
  utf8,
  uuid7,
  type AnyRecordPayload,
  type DocumentData,
  type RecordPayload,
  type ScaleResultData,
} from '../src/index.js';

const CEDILLA_RE = /[şţŞŢ]/;

describe('domain/scale — constants and official Romanian texts', () => {
  it('exposes exact scale kinds, severities, and item counts', () => {
    expect([...SCALE_KINDS]).toEqual(['phq9', 'gad7', 'who5', 'core10', 'ypcore', 'stres10']);
    expect([...SCALE_SEVERITIES]).toEqual([
      'minima',
      'usoara',
      'moderata',
      'moderat_severa',
      'severa',
    ]);
    for (const kind of SCALE_KINDS) {
      expect(ScaleKindSchema.parse(kind)).toBe(kind);
    }
    expect(ScaleKindSchema.safeParse('bdi2').success).toBe(false);

    expect(PHQ9_ITEMS).toHaveLength(9);
    expect(GAD7_ITEMS).toHaveLength(7);
    expect([...PHQ_GAD_ANSWER_OPTIONS]).toEqual([
      'Deloc',
      'Câteva zile',
      'Peste jumătate din zile',
      'Aproape zilnic',
    ]);
    expect([...PHQ9_DIFFICULTY_OPTIONS]).toEqual([
      'Deloc',
      'Oarecum',
      'Foarte mult',
      'Extrem de mult',
    ]);
  });

  it('uses comma-below Romanian diacritics only and fixes GAD-7 item 5 typo', () => {
    const allTexts = [
      PFIZER_SCALE_LICENSE,
      PHQ9_TITLE,
      PHQ9_INSTRUCTION,
      ...PHQ9_ITEMS,
      PHQ9_DIFFICULTY_QUESTION,
      ...PHQ9_DIFFICULTY_OPTIONS,
      ...PHQ_GAD_ANSWER_OPTIONS,
      GAD7_TITLE,
      GAD7_INSTRUCTION,
      ...GAD7_ITEMS,
      STRES10_TITLE,
      STRES10_QUESTION,
    ];

    for (const text of allTexts) {
      expect(text).not.toMatch(CEDILLA_RE);
      expect(text).not.toContain('v-a fost-a fost');
    }

    expect(GAD7_ITEMS[4]).toBe(
      'O neliniște excesivă, din cauza căreia v-a fost dificil să stați liniștit',
    );
    expect(PHQ9_TITLE).toBe('CHESTIONAR PRIVIND STAREA DE SĂNĂTATE A PACIENTULUI-9 (PHQ-9)');
    expect(GAD7_TITLE).toBe('GAD-7');
    expect(STRES10_TITLE).toBe('Nivel stres (1–10)');
    expect(STRES10_QUESTION).toBe('Cât de stresat(ă) te-ai simțit în ultima săptămână?');
    expect(PFIZER_SCALE_LICENSE).toContain('Pfizer Inc.');
  });
});

describe('domain/scale — schema, scoring, severity, and risk signal', () => {
  it('validates PHQ-9 payloads and rejects invalid lengths, values, or mismatched scores', () => {
    const valid: ScaleResultData = {
      clientId: uuid7(),
      sessionId: uuid7(),
      scale: 'phq9',
      answers: [0, 1, 2, 3, 0, 1, 2, 3, 1],
      score: 13,
      difficulty: 2,
      date: '2026-06-10',
    };
    expect(ScaleResultDataSchema.parse(valid)).toEqual(valid);
    expect(
      ScaleResultDataSchema.parse({ ...valid, sessionId: null, difficulty: null }),
    ).toMatchObject({ sessionId: null, difficulty: null });

    // Wrong length
    expect(
      ScaleResultDataSchema.safeParse({ ...valid, answers: [0, 1, 2], score: 3 }).success,
    ).toBe(false);
    // Out-of-range answer
    expect(
      ScaleResultDataSchema.safeParse({
        ...valid,
        answers: [4, 0, 0, 0, 0, 0, 0, 0, 0],
        score: 4,
      }).success,
    ).toBe(false);
    expect(
      ScaleResultDataSchema.safeParse({
        ...valid,
        answers: [-1, 0, 0, 0, 0, 0, 0, 0, 0],
        score: 0,
      }).success,
    ).toBe(false);
    // Mismatched score
    expect(ScaleResultDataSchema.safeParse({ ...valid, score: 12 }).success).toBe(false);
    // Invalid difficulty
    expect(ScaleResultDataSchema.safeParse({ ...valid, difficulty: 4 }).success).toBe(false);
  });

  it('validates GAD-7 payloads and enforces difficulty === null', () => {
    const valid: ScaleResultData = {
      clientId: uuid7(),
      sessionId: null,
      scale: 'gad7',
      answers: [3, 3, 3, 3, 3, 3, 3],
      score: 21,
      difficulty: null,
      date: '2026-06-10',
    };
    expect(ScaleResultDataSchema.parse(valid)).toEqual(valid);

    expect(ScaleResultDataSchema.safeParse({ ...valid, difficulty: 0 }).success).toBe(false);
    expect(
      ScaleResultDataSchema.safeParse({ ...valid, answers: [1, 2, 3], score: 6 }).success,
    ).toBe(false);
    expect(ScaleResultDataSchema.safeParse({ ...valid, score: 20 }).success).toBe(false);
  });

  it('validates Stres 1–10 payloads and enforces range 1..10 and difficulty === null', () => {
    const valid: ScaleResultData = {
      clientId: uuid7(),
      sessionId: null,
      scale: 'stres10',
      answers: [7],
      score: 7,
      difficulty: null,
      date: '2026-06-10',
    };
    expect(ScaleResultDataSchema.parse(valid)).toEqual(valid);

    expect(ScaleResultDataSchema.safeParse({ ...valid, answers: [0], score: 0 }).success).toBe(
      false,
    );
    expect(ScaleResultDataSchema.safeParse({ ...valid, answers: [11], score: 11 }).success).toBe(
      false,
    );
    expect(ScaleResultDataSchema.safeParse({ ...valid, answers: [5, 2], score: 7 }).success).toBe(
      false,
    );
    expect(ScaleResultDataSchema.safeParse({ ...valid, score: 6 }).success).toBe(false);
    expect(ScaleResultDataSchema.safeParse({ ...valid, difficulty: 1 }).success).toBe(false);
  });

  it('computes scoreScale and scaleSeverity accurately across all bands', () => {
    expect(scoreScale('phq9', [0, 1, 2, 3, 0, 1, 2, 3, 0])).toBe(12);
    expect(scoreScale('gad7', [1, 1, 1, 1, 1, 1, 1])).toBe(7);
    expect(scoreScale('stres10', [8])).toBe(8);

    // PHQ-9 bands
    expect(scaleSeverity('phq9', 0)).toBe('minima');
    expect(scaleSeverity('phq9', 4)).toBe('minima');
    expect(scaleSeverity('phq9', 5)).toBe('usoara');
    expect(scaleSeverity('phq9', 9)).toBe('usoara');
    expect(scaleSeverity('phq9', 10)).toBe('moderata');
    expect(scaleSeverity('phq9', 14)).toBe('moderata');
    expect(scaleSeverity('phq9', 15)).toBe('moderat_severa');
    expect(scaleSeverity('phq9', 19)).toBe('moderat_severa');
    expect(scaleSeverity('phq9', 20)).toBe('severa');
    expect(scaleSeverity('phq9', 27)).toBe('severa');

    // GAD-7 bands
    expect(scaleSeverity('gad7', 0)).toBe('minima');
    expect(scaleSeverity('gad7', 4)).toBe('minima');
    expect(scaleSeverity('gad7', 5)).toBe('usoara');
    expect(scaleSeverity('gad7', 9)).toBe('usoara');
    expect(scaleSeverity('gad7', 10)).toBe('moderata');
    expect(scaleSeverity('gad7', 14)).toBe('moderata');
    expect(scaleSeverity('gad7', 15)).toBe('severa');
    expect(scaleSeverity('gad7', 21)).toBe('severa');

    // Stres 1–10 has no severity bands
    expect(scaleSeverity('stres10', 1)).toBeNull();
    expect(scaleSeverity('stres10', 5)).toBeNull();
    expect(scaleSeverity('stres10', 10)).toBeNull();
  });

  it('detects PHQ-9 item 9 risk signal only for PHQ-9 with answer[8] > 0', () => {
    expect(hasRiskSignal({ scale: 'phq9', answers: [3, 3, 3, 3, 3, 3, 3, 3, 0] })).toBe(false);
    expect(hasRiskSignal({ scale: 'phq9', answers: [0, 0, 0, 0, 0, 0, 0, 0, 1] })).toBe(true);
    expect(hasRiskSignal({ scale: 'phq9', answers: [0, 0, 0, 0, 0, 0, 0, 0, 3] })).toBe(true);
    expect(hasRiskSignal({ scale: 'gad7', answers: [3, 3, 3, 3, 3, 3, 3] })).toBe(false);
    expect(hasRiskSignal({ scale: 'stres10', answers: [10] })).toBe(false);
  });
});

describe('domain/scale — WHO-5, CORE-10 and YP-CORE', () => {
  const result = (scale: ScaleResultData['scale'], answers: number[], score: number) => ({
    clientId: uuid7(),
    sessionId: null,
    scale,
    answers,
    score,
    difficulty: null,
    date: '2026-12-23',
  });
  const ok = (...input: Parameters<typeof result>) =>
    ScaleResultDataSchema.safeParse(result(...input)).success;

  it('keeps the wording of the sources, with comma-below diacritics and a licence', () => {
    for (const scale of QUESTION_SCALES) {
      const form = SCALE_FORMS[scale];
      expect(form.license).not.toBe('');
      expect(new Set(form.items).size).toBe(form.items.length);
      expect(JSON.stringify(form)).not.toMatch(CEDILLA_RE);
    }
    expect(SCALE_FORMS.who5.items).toHaveLength(5);
    expect(SCALE_FORMS.core10.items).toHaveLength(10);
    expect(SCALE_FORMS.ypcore.items).toHaveLength(10);
    for (const scale of ['core10', 'ypcore'] as const)
      expect(SCALE_FORMS[scale].license).toBe(
        '© CORE System Trust: https://www.coresystemtrust.org.uk/copyright.pdf',
      );
    expect(SCALE_FORMS.who5.license).toContain('CC BY-NC-SA 3.0 IGO');
  });

  it('gives WHO-5 as a percentage, where more is better', () => {
    expect(scaleOptions('who5', 0).map((option) => option.points)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(scoreScale('who5', [5, 5, 5, 5, 5])).toBe(100);
    expect(scoreScale('who5', [3, 2, 0, 1, 4])).toBe(40);
    expect(scaleMax('who5')).toBe(100);
    expect(scaleSeverity('who5', 40)).toBeNull();
    expect(ok('who5', [3, 2, 0, 1, 4], 40)).toBe(true);
    expect(ok('who5', [3, 2, 0, 1, 4], 10)).toBe(false);
    expect(ok('who5', [6, 2, 0, 1, 4], 52)).toBe(false);
    expect(ok('who5', [5, 5, 5, 5], 80)).toBe(false);
  });

  it('counts the positive items of the CORE forms the other way round, as printed', () => {
    const points = (scale: 'core10' | 'ypcore', label: string) =>
      SCALE_FORMS[scale].items.map(
        (_, item) => scaleOptions(scale, item).find((option) => option.label === label)?.points,
      );
    expect(points('core10', 'deloc')).toEqual([0, 4, 4, 0, 0, 0, 0, 0, 0, 0]);
    expect(points('core10', 'des')).toEqual([3, 1, 1, 3, 3, 3, 3, 3, 3, 3]);
    expect(points('ypcore', 'deloc')).toEqual([0, 0, 4, 0, 4, 0, 0, 0, 0, 4]);
    for (const scale of ['core10', 'ypcore'] as const) {
      expect(scaleMax(scale)).toBe(40);
      expect(scaleSeverity(scale, 25)).toBeNull();
      expect(ok(scale, [0, 4, 4, 0, 0, 0, 0, 0, 0, 1], 9)).toBe(true);
      expect(ok(scale, [0, 4, 4, 0, 0, 0, 0, 0, 0, 5], 13)).toBe(false);
      expect(
        ScaleResultDataSchema.safeParse({
          ...result(scale, Array<number>(10).fill(0), 0),
          difficulty: 1,
        }).success,
      ).toBe(false);
    }
  });

  it('signals thoughts of suicide or self-harm on their own question only', () => {
    const only = (item: number) => Array.from({ length: 10 }, (_, i) => (i === item ? 1 : 0));
    expect(SCALE_FORMS.core10.items[5]).toContain('capăt zilelor');
    expect(SCALE_FORMS.ypcore.items[3]).toContain('să mă rănesc');
    for (let item = 0; item < 10; item++) {
      expect(hasRiskSignal({ scale: 'core10', answers: only(item) })).toBe(item === 5);
      expect(hasRiskSignal({ scale: 'ypcore', answers: only(item) })).toBe(item === 3);
    }
    expect(hasRiskSignal({ scale: 'who5', answers: [0, 0, 0, 0, 0] })).toBe(false);
  });

  it('checks the number and the range of the answers of every scale', () => {
    expect(hasValidAnswers('stres10', [1])).toBe(true);
    expect(hasValidAnswers('stres10', [0])).toBe(false);
    for (const scale of QUESTION_SCALES) {
      const most = SCALE_FORMS[scale].items.map((_, item) =>
        Math.max(...scaleOptions(scale, item).map((option) => option.points)),
      );
      expect(hasValidAnswers(scale, most)).toBe(true);
      expect(scoreScale(scale, most)).toBe(scaleMax(scale));
      expect(hasValidAnswers(scale, most.slice(1))).toBe(false);
      expect(hasValidAnswers(scale, [...most.slice(1), 9])).toBe(false);
      expect(hasValidAnswers(scale, [...most.slice(1), 0.5])).toBe(false);
    }
  });
});

describe('domain/document — schemas, constants, and detectSafeFileMime', () => {
  it('exports exact MIME lists and byte limits', () => {
    expect([...ALLOWED_DOCUMENT_MIMES]).toEqual([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
    ]);
    expect([...ALLOWED_LOGO_MIMES]).toEqual(['image/png', 'image/jpeg']);
    expect(DocumentMimeSchema.safeParse('image/svg+xml').success).toBe(false);
    expect(LogoMimeSchema.safeParse('image/webp').success).toBe(false);
    expect(MAX_DOCUMENT_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_LOGO_BYTES).toBe(1 * 1024 * 1024);
    expect(ACCOUNT_BLOB_QUOTA_BYTES).toBe(250 * 1024 * 1024);
    expect(LOCAL_BLOB_CACHE_MAX_BYTES).toBe(50 * 1024 * 1024);
  });

  it('validates DocumentDataSchema', () => {
    const valid: DocumentData = {
      clientId: uuid7(),
      name: '  Evaluare inițială.pdf  ',
      mime: 'application/pdf',
      size: 2048,
      blobId: uuid7(),
    };
    const parsed = DocumentDataSchema.parse(valid);
    expect(parsed.name).toBe('Evaluare inițială.pdf');

    expect(DocumentDataSchema.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(DocumentDataSchema.safeParse({ ...valid, name: 'a'.repeat(181) }).success).toBe(false);
    expect(DocumentDataSchema.safeParse({ ...valid, size: 0 }).success).toBe(false);
    expect(DocumentDataSchema.safeParse({ ...valid, size: MAX_DOCUMENT_BYTES + 1 }).success).toBe(
      false,
    );
    expect(DocumentDataSchema.safeParse({ ...valid, mime: 'text/html' }).success).toBe(false);
    expect(DocumentDataSchema.safeParse({ ...valid, blobId: 'not-a-uuid' }).success).toBe(false);
  });

  it('detectSafeFileMime accepts valid PDF, PNG, JPEG, WebP, and plain text', () => {
    expect(detectSafeFileMime(utf8('%PDF-1.7\n...'), 'application/octet-stream')).toBe(
      'application/pdf',
    );
    expect(
      detectSafeFileMime(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        'image/png',
      ),
    ).toBe('image/png');
    expect(detectSafeFileMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg')).toBe(
      'image/jpeg',
    );
    expect(
      detectSafeFileMime(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
        'image/webp',
      ),
    ).toBe('image/webp');
    expect(detectSafeFileMime(utf8('Notițe client: evoluție bună.\n'), 'text/plain')).toBe(
      'text/plain',
    );
  });

  it('detectSafeFileMime rejects SVG, HTML, polyglot text, executables, and unknown binaries', () => {
    // SVG declared as SVG or text/plain
    expect(
      detectSafeFileMime(utf8('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'),
    ).toBeNull();
    expect(detectSafeFileMime(utf8('  \n<SVG onload="alert(1)"/>'), 'text/plain')).toBeNull();
    expect(detectSafeFileMime(utf8('<?xml version="1.0"?><svg></svg>'), 'text/plain')).toBeNull();
    // HTML declared as text/plain or text/html
    expect(detectSafeFileMime(utf8('<!DOCTYPE html><html></html>'), 'text/plain')).toBeNull();
    expect(detectSafeFileMime(utf8('  <html><body>hi</body></html>'), 'text/plain')).toBeNull();
    expect(detectSafeFileMime(utf8('<!doctype html><p>x</p>'), 'text/html')).toBeNull();
    // Text with null byte
    expect(detectSafeFileMime(new Uint8Array([0x41, 0x42, 0x00, 0x43]), 'text/plain')).toBeNull();
    // Text not declared as text/plain
    expect(detectSafeFileMime(utf8('plain text'), 'application/octet-stream')).toBeNull();
    // Windows PE executable (MZ)
    expect(
      detectSafeFileMime(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), 'application/octet-stream'),
    ).toBeNull();
    // Empty
    expect(detectSafeFileMime(new Uint8Array(0), 'text/plain')).toBeNull();
  });
});

describe('api/blobs, profile logo fields, record kinds, and aadBlob', () => {
  it('validates BlobQuotaResponse and BlobPutResponse', () => {
    expect(BlobQuotaResponse.parse({ usedBytes: 0, quotaBytes: ACCOUNT_BLOB_QUOTA_BYTES })).toEqual(
      { usedBytes: 0, quotaBytes: ACCOUNT_BLOB_QUOTA_BYTES },
    );
    expect(BlobQuotaResponse.safeParse({ usedBytes: -1, quotaBytes: 100 }).success).toBe(false);
    expect(BlobQuotaResponse.safeParse({ usedBytes: 0, quotaBytes: 0 }).success).toBe(false);

    const id = uuid7();
    expect(
      BlobPutResponse.parse({
        id,
        size: 1024,
        usedBytes: 1024,
        quotaBytes: ACCOUNT_BLOB_QUOTA_BYTES,
      }),
    ).toEqual({ id, size: 1024, usedBytes: 1024, quotaBytes: ACCOUNT_BLOB_QUOTA_BYTES });
    expect(
      BlobPutResponse.safeParse({ id: 'bad', size: 1024, usedBytes: 1024, quotaBytes: 10000 })
        .success,
    ).toBe(false);
    expect(
      BlobPutResponse.safeParse({ id, size: 0, usedBytes: 0, quotaBytes: 10000 }).success,
    ).toBe(false);
  });

  it('keeps ProfileDataSchema backward-compatible with and without logo fields', () => {
    // Existing profile without logo fields
    expect(ProfileDataSchema.parse(PROFILE_DEFAULTS)).toEqual(PROFILE_DEFAULTS);

    // Profile with null logo fields
    const withNullLogo = { ...PROFILE_DEFAULTS, logoBlobId: null, logoMime: null };
    expect(ProfileDataSchema.parse(withNullLogo)).toEqual(withNullLogo);

    // Profile with valid logo fields
    const withLogo = {
      ...PROFILE_DEFAULTS,
      logoBlobId: uuid7(),
      logoMime: 'image/png' as const,
    };
    expect(ProfileDataSchema.parse(withLogo)).toEqual(withLogo);

    // Rejects invalid logo MIME or UUID
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, logoMime: 'image/svg+xml' }).success,
    ).toBe(false);
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, logoBlobId: 'not-uuid' }).success,
    ).toBe(false);
  });

  it('expands ENTITY_KINDS, LONG_TEXT_FIELDS, and AnyRecordPayload with scale and document', () => {
    expect([...ENTITY_KINDS]).toEqual([
      'profile',
      'client',
      'session',
      'appointment',
      'scale',
      'document',
      'receipt',
    ]);
    expect(EntityKindSchema.parse('scale')).toBe('scale');
    expect(EntityKindSchema.parse('document')).toBe('document');
    expect(LONG_TEXT_FIELDS.scale).toEqual([]);
    expect(LONG_TEXT_FIELDS.document).toEqual([]);

    const scaleRecord: RecordPayload<ScaleResultData, 'scale'> = {
      kind: 'scale',
      id: uuid7(),
      data: {
        clientId: uuid7(),
        sessionId: null,
        scale: 'stres10',
        answers: [5],
        score: 5,
        difficulty: null,
        date: '2026-06-10',
      },
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 1,
    };
    const docRecord: RecordPayload<DocumentData, 'document'> = {
      kind: 'document',
      id: uuid7(),
      data: {
        clientId: uuid7(),
        name: 'raport.pdf',
        mime: 'application/pdf',
        size: 512,
        blobId: uuid7(),
      },
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 1,
    };
    const payloads: AnyRecordPayload[] = [scaleRecord, docRecord];
    expect(payloads.map((p) => p.kind)).toEqual(['scale', 'document']);
  });

  it('computes aadBlob as UTF-8 bytes of dc:v1:blob:{userId}:{blobId}', () => {
    const userId = uuid7();
    const blobId = uuid7();
    const result = aadBlob(userId, blobId);
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result).toEqual(utf8(`dc:v1:blob:${userId}:${blobId}`));
    expect(aadBlob(userId, uuid7())).not.toEqual(result);
  });
});
