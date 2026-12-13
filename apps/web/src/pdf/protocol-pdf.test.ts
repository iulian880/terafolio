import { resolve } from 'node:path';
import { CLIENT_DEFAULTS, uuid7, type SessionData } from '@dc/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { downloadBlob } from '../lib/download';
import { shareOrDownloadPdf } from '../lib/share-or-download';
import { t } from '../text/ro';
import { registerPdfFonts } from './fonts';
import { buildProtocolPdf } from './protocol-pdf';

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
    q1: answer,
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
  const blob = await buildProtocolPdf({ session, client, practiceName: 'Cabinet' });
  const pdf = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf.match(/\/FontFile2/g)?.length).toBeGreaterThanOrEqual(3);
  const count = pdf.match(/\/Type \/Page\b/g)?.length ?? 0;
  expect(count).toBeGreaterThanOrEqual(2);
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
