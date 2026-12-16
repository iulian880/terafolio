import { resolve } from 'node:path';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { CLIENT_DEFAULTS, uuid7, type ClientData, type SessionData } from '@dc/shared';
import { describe, expect, it } from 'vitest';
import { pickSupervisionSessions, supervisionPdfFilename } from '../lib/supervision';
import type { SessionRecord } from '../local/entities';
import { registerPdfFonts } from './fonts';
import { buildSupervisionPdf, supervisionDocument } from './supervision-pdf';

const client: ClientData = {
  ...CLIENT_DEFAULTS,
  number: 7,
  numberProvisional: false,
  code: 'SV',
  displayName: 'Ștefania Marin',
  startDate: '2026-02-01',
  age: 34,
  fee: 351,
  reason: 'Anxietate de performanță',
  notes: 'Mama, Elena Ionescu, a sunat',
  planGoals: 'Reglare emoțională',
  supervision: true,
};

function session(no: number, patch: Partial<SessionData> = {}): SessionRecord {
  const data: SessionData = {
    clientId: uuid7(),
    protocolNo: 100 + no,
    protocolProvisional: false,
    sessionNo: no,
    date: `2026-03-${String(no).padStart(2, '0')}`,
    durationMin: 50,
    therapistName: 'Ioana Popescu',
    clientLabel: '#007 · SV',
    q1: 'Observație ' + no,
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'platita',
    paymentMethod: 'card',
    paymentAmount: 777,
    appointmentId: null,
    ...patch,
  };
  return {
    kind: 'session',
    id: uuid7(),
    data,
    fields: {},
    conflicts: [],
    deletedHlc: null,
    createdAt: no,
    updatedAt: no,
  };
}

/** Collects every literal string rendered by the react-pdf tree. */
function texts(node: ReactNode): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === 'function') return texts((el.type as (p: unknown) => ReactNode)(el.props));
  return texts(el.props.children);
}

describe('supervision selection', () => {
  it('prioritizes sessions marked for supervision, keeps only finalized ones and reads chronologically', () => {
    const all = [
      session(1, { supervision: true }),
      session(2),
      session(3),
      session(4, { supervision: true }),
      session(5),
      session(6, { status: 'in_lucru' }),
    ];
    const picked = pickSupervisionSessions(all, 3).map((s) => s.data.sessionNo);
    expect(picked).toEqual([1, 4, 5]);
    expect(pickSupervisionSessions(all, 'all').map((s) => s.data.sessionNo)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(supervisionPdfFilename(7, 'sv')).toBe('Rezumat-supervizare-007-SV.pdf');
  });
});

describe('supervision PDF', () => {
  const input = {
    client,
    sessions: [session(1, { supervision: true }), session(2)].map((s) => s.data),
    scales: [
      {
        clientId: uuid7(),
        sessionId: null,
        scale: 'phq9' as const,
        answers: [1, 1, 1, 1, 1, 1, 1, 1, 0],
        difficulty: null,
        score: 8,
        date: '2026-03-02',
      },
    ],
    includePlan: true,
    includeScales: true,
  };

  it('renders case data, plan, protocols and scales but never names, notes or payment data', () => {
    const text = texts(supervisionDocument(input)).join('\n');
    for (const expected of [
      'Rezumat de caz pentru supervizare',
      '#007',
      'SV',
      '34',
      'Anxietate de performanță',
      'Reglare emoțională',
      'Observație 1',
      'Marcat pentru supervizare',
      'PHQ-9',
    ])
      expect(text).toContain(expected);
    for (const forbidden of ['Popescu', 'Ionescu', 'Marin', '777', '351', 'card', 'Plătită', 'RON'])
      expect(text).not.toContain(forbidden);
  });

  it('builds a valid A4 PDF with embedded fonts and refuses provisional numbers', async () => {
    registerPdfFonts({
      regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
      bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
      mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
    });
    const blob = await buildSupervisionPdf(input);
    const pdf = new TextDecoder('latin1').decode(await blob.arrayBuffer());
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.match(/\/FontFile2/g)?.length).toBeGreaterThanOrEqual(2);
    await expect(
      buildSupervisionPdf({ ...input, client: { ...client, numberProvisional: true } }),
    ).rejects.toThrow('provisional');
    await expect(
      buildSupervisionPdf({
        ...input,
        sessions: [session(3, { protocolProvisional: true }).data],
      }),
    ).rejects.toThrow('provisional');
  });
});
