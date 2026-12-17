import { inflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { CLIENT_DEFAULTS, uuid7, type SessionData } from '@dc/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { downloadBlob } from '../lib/download';
import { shareOrDownloadPdf } from '../lib/share-or-download';
import { t } from '../text/ro';
import { registerPdfFonts } from './fonts';
import { buildProtocolPdf } from './protocol-pdf';

vi.mock('./accpi/antet.jpg?inline', async () => {
  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile('src/pdf/accpi/antet.jpg');
  return { default: 'data:image/jpeg;base64,' + bytes.toString('base64') };
});
vi.mock('../lib/download', () => ({ downloadBlob: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it('embeds local fonts and paginates long Romanian answers with revision footers', async () => {
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
    mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
  });
  const footer = vi.spyOn(t.protocol, 'editedAfterFinalizeFooter');
  const pages = vi.spyOn(t.pdf, 'pageOf');
  const client = {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-03-01',
  };
  const answer = 'ș ț Ș Ț ă â î. '.repeat(120);
  const session: SessionData = {
    clientId: uuid7(),
    protocolNo: 1,
    protocolProvisional: false,
    sessionNo: 1,
    date: '2026-03-01',
    durationMin: 50,
    therapistName: 'Ioana',
    clientLabel: '#001 · AM',
    q1: 'Ș'.repeat(2000) + ' ' + answer,
    q2: answer,
    q3: answer,
    q4: answer,
    q5: answer,
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: Date.UTC(2026, 2, 2),
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 0,
    appointmentId: null,
  };
  const blob = await buildProtocolPdf({ session, client, practiceName: 'WWW '.repeat(30) });
  const bytes = Buffer.from(await blob.arrayBuffer());
  let footerCount = 0;
  // Inspect rendered PDF operators. Only the three footer cells use 9 pt.
  for (const match of bytes.toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    if (match[1]?.startsWith('\xff\xd8')) continue;
    const commands = inflateSync(Buffer.from(match[1] ?? '', 'latin1')).toString('latin1');
    if (!commands.includes('BT\n')) continue;
    expect(commands.match(/ 9 Tf\n/g)).toHaveLength(3);
    // The final translation at the left page margin must stay below the content
    // and above the bottom edge (A4 height 842 pt, bottom padding 62 pt).
    const translations = [...commands.matchAll(/^1 0 0 1 40 ([\d.]+) cm$/gm)];
    const top = Number(translations.at(-1)?.[1]);
    expect(top).toBeGreaterThanOrEqual(780);
    expect(top).toBeLessThan(820);
    footerCount++;
  }
  const pdf = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf.match(/\/FontFile2/g)?.length).toBeGreaterThanOrEqual(3);
  const count = pdf.match(/\/Type \/Page\b/g)?.length ?? 0;
  expect(count).toBeGreaterThanOrEqual(2);
  expect(footerCount).toBe(count);
  expect(footer).toHaveReturnedWith('Modificat după finalizare la 02.03.2026');
  expect(pages).toHaveBeenCalledWith(count, count);
});
it.each(['supported', 'abort', 'unsupported', 'error'])(
  'handles file sharing when %s',
  async (mode) => {
    const share = vi.fn();
    if (mode === 'abort') share.mockRejectedValue(new DOMException('', 'AbortError'));
    if (mode === 'error') share.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    vi.stubGlobal('navigator', { canShare: () => mode !== 'unsupported', share });
    const blob = new Blob(['PDF']);
    await shareOrDownloadPdf(blob, 'test.pdf', 'Protocol');
    if (mode === 'unsupported') expect(share).not.toHaveBeenCalled();
    else
      expect(share).toHaveBeenCalledWith({
        files: [expect.objectContaining({ name: 'test.pdf', type: 'application/pdf' })],
        title: 'Protocol',
      });
    if (mode === 'unsupported' || mode === 'error')
      expect(downloadBlob).toHaveBeenCalledWith(blob, 'test.pdf');
    else expect(downloadBlob).not.toHaveBeenCalled();
  },
);
it('skips fallback if the vault locks during sharing', async () => {
  let unlocked = true;
  vi.stubGlobal('navigator', {
    canShare: () => true,
    share: () => {
      unlocked = false;
      throw new Error('share failed');
    },
  });
  await shareOrDownloadPdf(new Blob(), 'test.pdf', 'Protocol', () => unlocked);
  expect(downloadBlob).not.toHaveBeenCalled();
});
it('draws the practice logo as an embedded image, falling back to the ACCPI emblem', async () => {
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
    mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
  });
  const png = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    ),
    (c) => c.charCodeAt(0),
  );
  const session: SessionData = {
    clientId: uuid7(),
    protocolNo: 2,
    protocolProvisional: false,
    sessionNo: 1,
    date: '2026-03-01',
    durationMin: 50,
    therapistName: 'Ioana',
    clientLabel: '#001 · AM',
    q1: 'a',
    q2: 'b',
    q3: 'c',
    q4: 'd',
    q5: 'e',
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 0,
    appointmentId: null,
  };
  const render = async (logo?: { bytes: Uint8Array; mime: string }) =>
    new TextDecoder('latin1').decode(
      await (await buildProtocolPdf({ session, practiceName: 'Cabinet', logo })).arrayBuffer(),
    );
  expect(await render({ bytes: png, mime: 'image/png' })).toMatch(/\/Subtype \/Image/);
  expect(await render()).toMatch(/\/DCTDecode/);
});
