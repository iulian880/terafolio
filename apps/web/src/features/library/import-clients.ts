import { CLIENT_DEFAULTS, ClientDataSchema, type ClientData } from '@terafolio/shared';

export const IMPORT_LIMIT = 250;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const importColumns = [
  'Cod',
  'Nume',
  'Status',
  'Vârstă',
  'Data începerii',
  'Tarif',
  'Frecvență',
  'Motiv',
  'Observații',
];
export type DataRow = { row: number; cells: string[] };
export type ClientDraft = Omit<ClientData, 'number' | 'numberProvisional'>;
type PreviewRow = { row: number; code: string; name: string; issue?: string; draft?: ClientDraft };

export class ImportError extends Error {}

function normalized(value: string) {
  return value
    .trim()
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function parseCSV(source: string): DataRow[] {
  const csv = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = csv.split('\n', 1)[0] ?? '';
  const separator = [';', ',', '\t'].sort(
    (a, b) => first.split(b).length - first.split(a).length,
  )[0];
  const rows: DataRow[] = [];
  let cells: string[] = [],
    cell = '',
    quoted = false,
    closed = false,
    line = 1,
    row = 1;
  for (let i = 0; i <= csv.length; i++) {
    const char = csv[i] ?? '\n';
    if (quoted) {
      if (char === '"') {
        if (csv[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        cell += char;
        if (char === '\n') line++;
      }
    } else if (char === separator || char === '\n') {
      cells.push(cell.trim());
      if (cells.length > 64) throw new ImportError('Fișierul poate avea cel mult 64 de coloane.');
      cell = '';
      closed = false;
      if (char === '\n') {
        if (cells.some(Boolean)) rows.push({ row, cells });
        if (rows.length > IMPORT_LIMIT + 1)
          throw new ImportError('Alege cel mult ' + IMPORT_LIMIT + ' de dosare odată.');
        cells = [];
        row = ++line;
      }
    } else if (char === '"' && !cell && !closed) {
      quoted = true;
    } else if (char === '"' || (closed && char.trim())) {
      throw new ImportError('Verifică ghilimelele de la rândul ' + row + '.');
    } else cell += char;
  }
  if (quoted) throw new ImportError('Lipsesc ghilimelele de închidere la rândul ' + row + '.');
  return rows;
}

function dateValue(text: string, excel: boolean, date1904: boolean) {
  if (excel && /^\d{1,5}(\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text));
    if (!date1904 && serial === 60) return '';
    const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    return new Date(start + serial * 86400000).toISOString().slice(0, 10);
  }
  return text.replace(
    /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/,
    (_, day: string, month: string, year: string) =>
      year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0'),
  );
}

const headings = {
  code: ['cod', 'codclient', 'codpacient', 'code'],
  displayName: ['nume', 'numepacient', 'numeclient', 'name', 'displayname'],
  status: ['status', 'stare'],
  age: ['varsta', 'varstaani', 'age'],
  startDate: ['data', 'datainceperii', 'datainceput', 'startdate'],
  fee: ['tarif', 'tarifron', 'tarifsedintaron', 'tarifsedinta', 'fee'],
  frequency: ['frecventa', 'frequency'],
  reason: ['motiv', 'motivulprezentarii', 'reason'],
  notes: ['observatii', 'observatiigenerale', 'notite', 'notes'],
} as const;
type Column = keyof typeof headings;
const messages: Record<string, string> = {
  code: 'Cod obligatoriu, maximum 4 caractere',
  displayName: 'Nume prea lung',
  status: 'Status necunoscut',
  age: 'Vârstă între 1 și 120',
  startDate: 'Dată incorectă',
  fee: 'Tarif întreg între 0 și 100.000',
  frequency: 'Frecvență necunoscută',
  reason: 'Motiv prea lung',
  notes: 'Observații prea lungi',
};
const statuses = new Map([
  ['activ', 'activ'],
  ['inpauza', 'pauza'],
  ['pauza', 'pauza'],
  ['incheiat', 'incheiat'],
]);
const frequencies = new Map([
  ['saptamanal', 'saptamanal'],
  ['bilunar', 'bilunar'],
  ['lunar', 'lunar'],
  ['lacerere', 'la_cerere'],
]);
const schema = ClientDataSchema.omit({ number: true, numberProvisional: true });

export function previewRows(
  rows: DataRow[],
  existing: Iterable<string>,
  today: string,
  fee: number,
  excel = false,
  date1904 = false,
) {
  const [header, ...body] = rows;
  if (!header || !body.length) throw new ImportError('Adaugă antetul și cel puțin un dosar.');
  if (body.length > IMPORT_LIMIT)
    throw new ImportError('Alege cel mult ' + IMPORT_LIMIT + ' de dosare odată.');
  const columns = new Map<Column, number>();
  const ignored: string[] = [];
  header.cells.forEach((text, index) => {
    const col = Object.entries(headings).find(([, aliases]) =>
      aliases.some((a) => a === normalized(text)),
    )?.[0] as Column | undefined;
    if (!col) {
      if (text.trim()) ignored.push(text);
      return;
    }
    if (columns.has(col))
      throw new ImportError('Ai două coloane cu aceeași semnificație. Verifică antetul.');
    columns.set(col, index);
  });
  if (!columns.has('code'))
    throw new ImportError(
      'Prima linie trebuie să conțină o coloană „Cod”. Descarcă modelul CSV pentru format.',
    );
  const used = new Set([...existing].map((s) => s.trim().toUpperCase()));
  const seen = new Set<string>();
  const items = body.map(({ row, cells }): PreviewRow => {
    const read = (key: Column) => cells[columns.get(key) ?? -1]?.trim() ?? '';
    const number = (key: Column) => (/^\d+$/.test(read(key)) ? Number(read(key)) : NaN);
    const code = read('code').toUpperCase();
    const base = { row, code, name: read('displayName') };
    if (code && used.has(code)) return { ...base, issue: 'Cod deja în bibliotecă' };
    if (code && seen.has(code)) return { ...base, issue: 'Cod repetat în fișier' };
    seen.add(code);
    if (cells.length > header.cells.length && cells.slice(header.cells.length).some(Boolean))
      return { ...base, issue: 'Mai multe valori decât coloane' };
    const parsed = schema.safeParse({
      ...CLIENT_DEFAULTS,
      code,
      displayName: base.name,
      status: read('status') ? statuses.get(normalized(read('status'))) : CLIENT_DEFAULTS.status,
      age: read('age') ? number('age') : null,
      fee: read('fee') ? number('fee') : fee,
      startDate: read('startDate') ? dateValue(read('startDate'), excel, date1904) : today,
      frequency: read('frequency')
        ? frequencies.get(normalized(read('frequency')))
        : CLIENT_DEFAULTS.frequency,
      reason: read('reason'),
      notes: read('notes'),
    });
    if (!parsed.success)
      return {
        ...base,
        issue: parsed.error.issues
          .map((v) => messages[String(v.path[0])] ?? 'Valoare incorectă')
          .join(' · '),
      };
    return { ...base, draft: parsed.data };
  });
  return { items, ignored };
}

export async function readClientSheet(file: File) {
  if (file.size > MAX_FILE_BYTES) throw new ImportError('Alege un fișier de cel mult 2 MB.');
  if (/\.csv$/i.test(file.name)) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    return { rows: parseCSV(text), excel: false, date1904: false };
  }
  if (!/\.xlsx$/i.test(file.name)) throw new ImportError('Alege un fișier .xlsx sau .csv.');
  const { parseXlsx } = await import('./xlsx');
  return { ...parseXlsx(new Uint8Array(await file.arrayBuffer())), excel: true };
}
