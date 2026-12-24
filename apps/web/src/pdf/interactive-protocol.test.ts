import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { afterEach, expect, it, vi } from 'vitest';
import { uuid7, type SessionData } from '@terafolio/shared';
import { buildEditableProtocol } from './interactive-protocol';

const session: SessionData = {
  clientId: uuid7(),
  protocolNo: 10,
  sessionNo: 5,
  protocolProvisional: false,
  date: '2026-03-15',
  durationMin: 50,
  clientLabel: '#001 · OB',
  therapistName: 'Ioana Șerban',
  status: 'in_lucru',
  finalizedAt: null,
  editedAfterFinalizeAt: null,
  revisions: [],
  paymentAmount: 0,
  paymentMethod: null,
  paymentStatus: 'neplatita',
  appointmentId: null,
  supervision: false,
  q1: 'Primul rând cu diacritice.\nÎncă o idee. Știință, grijă și încredere.',
  q2: 'Tema ședinței',
  q3: 'Exersarea respirației',
  q4: 'Observații',
  q5: 'Pașii următori',
};
function localAssets() {
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = await readFile(
      url.endsWith('.pdf') ? 'src/pdf/accpi/protocol.pdf' : 'src/pdf/fonts/SourceSans3-Regular.ttf',
    );
    return new Response(new Uint8Array(bytes));
  });
}
afterEach(() => vi.unstubAllGlobals());

it('clears the supplied values and rebuilds ten editable, printable widgets', async () => {
  localAssets();
  const { blob } = await buildEditableProtocol();
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  const form = pdf.getForm();
  expect(form.getFields()).toHaveLength(10);
  for (const field of form.getFields()) {
    expect(field.isReadOnly()).toBe(false);
    expect(form.getTextField(field.getName()).getText() ?? '').toBe('');
    expect(field.acroField.getWidgets()).toHaveLength(1);
  }
});

it('embeds Romanian text, newlines and the entire scrollable answer without clipping another field', async () => {
  localAssets();
  const { blob, overflow } = await buildEditableProtocol(session);
  expect(overflow).toBe(false);
  const form = (await PDFDocument.load(await blob.arrayBuffer())).getForm();
  expect(form.getTextField('starea_clientului').getText()).toBe(session.q1);
  expect(form.getTextField('psihoterapeut').getText()).toBe(session.therapistName);
  expect(form.getTextField('protocol_nr').getText()).toBe('0010');
  const q2 = 'Ș'.repeat(20000);
  const result = await buildEditableProtocol({ ...session, q2 });
  expect(result.overflow).toBe(true);
  const doc = await PDFDocument.load(await result.blob.arrayBuffer());
  const field = doc.getForm().getTextField('diagnostic_sedinta');
  expect(field.isMultiline()).toBe(true);
  expect(field.isScrollable()).toBe(true);
  expect(field.getText()).toBe(q2);
});

it('keeps provisional protocols from leaving the vault even with an edited label', async () => {
  await expect(
    buildEditableProtocol({ ...session, protocolLabel: '0001', protocolProvisional: true }),
  ).rejects.toThrow('provisional');
});
