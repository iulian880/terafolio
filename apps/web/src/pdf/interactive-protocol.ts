import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, TextAlignment, rgb, type PDFFont } from 'pdf-lib';
import type { ClientData, SessionData } from '@terafolio/shared';
import { accpiAnswers, formLabels } from '../features/protocol/accpi';
import { fmtDate, t } from '../text/ro';
import sheetUrl from './accpi/protocol.pdf?url';
import fontUrl from './fonts/SourceSans3-Regular.ttf?url';

const ink = rgb(0.09, 0.17, 0.29);
const wine = rgb(0.55, 0.11, 0.25);
const p = t.protocol;

async function asset(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('ACCPI asset unavailable');
  return res.arrayBuffer();
}

// Bound appearance generation to the visible lines. The field value itself
// remains complete and scrollable, even for an unbroken 20,000-character note.
function visibleLines(value: string, font: PDFFont, size: number, width: number, limit: number) {
  const lines: string[] = [];
  let line = '';
  let used = 0;
  for (const char of value.replace(/\r\n?/g, '\n')) {
    const advance = char === '\n' ? 0 : font.widthOfTextAtSize(char, size);
    if (char === '\n' || used + advance > width) {
      const split = char !== '\n' ? line.lastIndexOf(' ') + 1 : 0;
      lines.push(split ? line.slice(0, split).trimEnd() : line);
      if (lines.length === limit) return { text: lines.join('\n'), overflow: true };
      line = split ? line.slice(split) : '';
      used = font.widthOfTextAtSize(line, size);
      if (char === '\n') continue;
    }
    used += advance;
    line += char;
  }
  return { text: [...lines, line].join('\n'), overflow: false };
}

/** Rebuild the ten widgets on the cleaned, vector A4 page supplied by the practice. */
export async function buildEditableProtocol(session?: SessionData, client?: ClientData) {
  if (session?.protocolProvisional || client?.numberProvisional) throw Error('provisional');
  const [sheet, fontBytes] = await Promise.all([asset(sheetUrl), asset(fontUrl)]);
  const doc = await PDFDocument.load(sheet);
  doc.registerFontkit(fontkit);
  // Embed the entire font so Romanian letters typed after export also work.
  const font = await doc.embedFont(fontBytes, { subset: false, customName: 'SourceSans3' });
  const page = doc.getPage(0);
  const form = doc.getForm();
  form.acroForm.dict.set(PDFName.of('DR'), doc.context.obj({ Font: { [font.name]: font.ref } }));
  const labels = session && formLabels(session);
  const subtitle = p.documentSubtitle(session?.durationMin ?? 50);
  page.drawText(subtitle, {
    font,
    size: 9,
    color: ink,
    y: page.getHeight() - 173,
    x: (page.getWidth() - font.widthOfTextAtSize(subtitle, 9)) / 2,
  });
  if (session?.editedAfterFinalizeAt != null) {
    page.drawText(p.editedAfterFinalizeFooter(fmtDate(session.editedAfterFinalizeAt)), {
      font,
      size: 9,
      color: wine,
      x: 32,
      y: 80,
    });
  }

  let overflow = false;
  function add(
    name: string,
    label: string,
    value: string,
    x: number,
    top: number,
    width: number,
    height: number,
    multiline = false,
  ) {
    const field = form.createTextField(name);
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(label));
    const number = name === 'protocol_nr';
    if (number) field.setAlignment(TextAlignment.Center);
    if (multiline) field.enableMultiline();
    field.enableScrolling();
    // Fit two, three or four complete lines in the 32/48/64 pt answer areas.
    const size = multiline
      ? 9.35
      : Math.max(
          8,
          Math.min(number ? 13 : 11, (width - 4) / (font.widthOfTextAtSize(value, 1) || 1)),
        );
    const limit = Math.max(1, Math.floor((height - 2) / (font.heightAtSize(size) * 1.2)));
    const preview = visibleLines(value, font, size, width - 5, multiline ? limit : 1);
    overflow ||= preview.overflow;
    field.acroField.setDefaultAppearance('/' + font.name + ' ' + size + ' Tf');
    field.setText(preview.text);
    field.addToPage(page, {
      x,
      y: page.getHeight() - top - height,
      width,
      height,
      font,
      textColor: number ? wine : ink,
      borderWidth: 0,
      backgroundColor: undefined,
      borderColor: undefined,
    });
    field.acroField.setValue(PDFHexString.fromText(value));
  }
  // Coordinates from the top left of the original page, in PDF points.
  add('protocol_nr', p.numberLabel, labels?.protocolLabel ?? '', 450, 138, 106, 23);
  add('data', p.meta.date, session ? fmtDate(session.date) : '', 35, 195, 125, 23);
  add('psihoterapeut', p.meta.therapist, session?.therapistName ?? '', 168, 195, 125, 23);
  add('id_client', p.meta.clientId, labels?.formClientId ?? '', 301, 195, 125, 23);
  add('sedinta_nr', p.meta.sessionNo, labels?.sessionLabel ?? '', 434, 195, 125, 23);
  for (const { field, name, top, rows } of accpiAnswers) {
    add(name, p.questions[field], session?.[field] ?? '', 36, top, 523, rows * 16, true);
  }
  const bytes = await doc.save({ updateFieldAppearances: false });
  return { blob: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), overflow };
}
