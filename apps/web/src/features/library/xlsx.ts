import { Unzip, UnzipInflate } from 'fflate';
import { IMPORT_LIMIT, ImportError, MAX_FILE_BYTES, type DataRow } from './import-clients';

const invalid = () =>
  new ImportError(
    'Nu am putut citi foaia Excel. Verifică formatul sau salvează prima foaie ca CSV UTF-8.',
  );
const tooLarge = () =>
  new ImportError(
    'Registrul e prea mare. Copiază tabelul într-un fișier separat, cu cel mult 250 de dosare.',
  );

// Read data parts only. No worksheet URL, formula, link, macro, image or style is evaluated.
// Decode incrementally and cap actual output even if the archive omits expanded sizes.
function workbookParts(bytes: Uint8Array) {
  if (bytes.length > MAX_FILE_BYTES) throw tooLarge();
  let budget = 8 * 1024 * 1024;
  let entries = 0;
  const parts = new Map<string, string>();
  const reader = new Unzip((file) => {
    if (++entries > 256) throw tooLarge();
    if (
      !/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(
        file.name,
      )
    )
      return;
    if (parts.has(file.name)) throw invalid();
    if ((file.originalSize ?? 0) > budget) throw tooLarge();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunks: string[] = [];
    file.ondata = (error, chunk, final) => {
      if (error) throw invalid();
      budget -= chunk.length;
      if (budget < 0) throw tooLarge();
      chunks.push(decoder.decode(chunk, { stream: !final }));
      if (final) parts.set(file.name, chunks.join(''));
    };
    file.start();
  });
  reader.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096) {
    reader.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  }
  return parts;
}
function xml(source: string | undefined) {
  if (!source || /<!DOCTYPE|<!ENTITY/i.test(source)) throw invalid();
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagNameNS('*', 'parsererror').length) throw invalid();
  return doc;
}

const nodes = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS('*', name));
const text = (element: Element) =>
  nodes(element, 't')
    .map((part) => part.textContent)
    .join('');

export function parseXlsx(bytes: Uint8Array) {
  const parts = workbookParts(bytes);
  const workbook = xml(parts.get('xl/workbook.xml'));
  const firstSheet = nodes(workbook, 'sheet')[0];
  const id = firstSheet?.getAttribute('r:id');
  if (!id || firstSheet?.getAttribute('state')?.toLowerCase().includes('hidden')) throw invalid();
  const relationships = xml(parts.get('xl/_rels/workbook.xml.rels'));
  const relation = nodes(relationships, 'Relationship').find(
    (item) => item.getAttribute('Id') === id,
  );
  const target = relation?.getAttribute('Target')?.replace(/^\/?xl\//, '');
  if (
    relation?.getAttribute('TargetMode') === 'External' ||
    !target ||
    !/^worksheets\/sheet\d+\.xml$/.test(target)
  )
    throw invalid();
  const sheet = xml(parts.get('xl/' + target));
  const shared = parts.get('xl/sharedStrings.xml');
  const strings = shared ? nodes(xml(shared), 'si').map(text) : [];
  const rows: DataRow[] = [];
  for (const entry of nodes(sheet, 'row')) {
    if (['1', 'true'].includes(entry.getAttribute('hidden') ?? '')) continue;
    const cells: string[] = [];
    for (const cell of nodes(entry, 'c')) {
      const field = cell.getAttribute('r')?.match(/^([A-Z]+)\d+$/)?.[1];
      if (!field) throw invalid();
      const column = [...field].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      const type = cell.getAttribute('t');
      if (nodes(cell, 'f').length || type === 'e')
        throw new ImportError(
          'Foaia conține formule sau erori. Lipește doar valorile într-un nou fișier Excel.',
        );
      const raw = nodes(cell, 'v')[0]?.textContent ?? '';
      if (type !== 'inlineStr' && !raw) continue;
      const value = type === 'inlineStr' ? text(cell) : type === 's' ? strings[Number(raw)] : raw;
      if (value === undefined) throw invalid();
      if (column >= 64) throw new ImportError('Fișierul poate avea cel mult 64 de coloane.');
      if (cells[column] !== undefined) throw invalid();
      cells[column] = value.trim();
    }
    const row = Number(entry.getAttribute('r') ?? rows.length + 1);
    if (!Number.isSafeInteger(row) || row < 1) throw invalid();
    if (cells.some(Boolean)) rows.push({ row, cells });
    if (rows.length > IMPORT_LIMIT + 1) throw tooLarge();
  }
  const epoch = nodes(workbook, 'workbookPr')[0]?.getAttribute('date1904');
  return { rows, date1904: epoch === '1' || epoch === 'true' };
}
