import {
  compareIsoDate,
  formatDossierNumber,
  type PaymentMethod,
  type PaymentStatus,
} from '@terafolio/shared';
import type { ClientRecord, ReceiptRecord, SessionRecord } from '../local/entities';

export interface MethodBucket {
  amount: number;
  count: number;
}

export interface MonthlyMethodTotals {
  cash: MethodBucket;
  card: MethodBucket;
  transfer: MethodBucket;
  unspecified: MethodBucket;
}

export interface FinancialRow {
  sessionId: string;
  clientId: string;
  date: string;
  dossierNumber: number;
  clientCode: string;
  protocolNo: number;
  protocolProvisional: boolean;
  paymentAmount: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
}

export interface MonthlyFinancialSummary {
  yearMonth: string;
  paidTotal: number;
  paidCount: number;
  unpaidTotal: number;
  unpaidCount: number;
  proBonoCount: number;
  totalSessions: number;
  byMethod: MonthlyMethodTotals;
  rows: FinancialRow[];
}

const STATUS_LABELS: Record<PaymentStatus, string> = {
  platita: 'Plătită',
  neplatita: 'Neplătită',
  pro_bono: 'Pro bono',
};

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  transfer: 'Transfer',
};

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;
const CSV_QUOTE_NEEDED_RE = /[;"\r\n]/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function formatDateRo(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

interface MatchedSession {
  session: SessionRecord;
  client: ClientRecord;
}

function collectMatchingSessions(
  sessions: readonly SessionRecord[],
  clientsById: ReadonlyMap<string, ClientRecord>,
  opts?: { yearMonth?: string; clientId?: string },
): MatchedSession[] {
  const monthPrefix = opts?.yearMonth ? `${opts.yearMonth}-` : null;
  const clientFilter = opts?.clientId ?? null;
  const matched: MatchedSession[] = [];

  for (const session of sessions) {
    if (session.deletedHlc !== null) {
      continue;
    }
    if (monthPrefix !== null && !session.data.date.startsWith(monthPrefix)) {
      continue;
    }
    if (clientFilter !== null && session.data.clientId !== clientFilter) {
      continue;
    }
    const client = clientsById.get(session.data.clientId);
    if (!client || client.deletedHlc !== null) {
      continue;
    }
    matched.push({ session, client });
  }

  matched.sort(
    (a, b) =>
      compareIsoDate(a.session.data.date, b.session.data.date) ||
      a.session.data.protocolNo - b.session.data.protocolNo ||
      compareStrings(a.session.id, b.session.id),
  );

  return matched;
}

export function currentYearMonth(todayIso: string): string {
  return todayIso.slice(0, 7);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return `${pad4(nextYear)}-${pad2(nextMonth)}`;
}

export function computeMonthlySummary(
  sessions: readonly SessionRecord[],
  clientsById: ReadonlyMap<string, ClientRecord>,
  yearMonth: string,
): MonthlyFinancialSummary {
  const matched = collectMatchingSessions(sessions, clientsById, { yearMonth });

  let paidTotal = 0;
  let paidCount = 0;
  let unpaidTotal = 0;
  let unpaidCount = 0;
  let proBonoCount = 0;

  const byMethod: MonthlyMethodTotals = {
    cash: { amount: 0, count: 0 },
    card: { amount: 0, count: 0 },
    transfer: { amount: 0, count: 0 },
    unspecified: { amount: 0, count: 0 },
  };

  const rows: FinancialRow[] = [];

  for (const { session, client } of matched) {
    const { paymentAmount, paymentStatus, paymentMethod } = session.data;

    if (paymentStatus === 'platita') {
      paidTotal += paymentAmount;
      paidCount += 1;
      const bucket = byMethod[paymentMethod ?? 'unspecified'];
      bucket.amount += paymentAmount;
      bucket.count += 1;
    } else if (paymentStatus === 'neplatita') {
      unpaidTotal += paymentAmount;
      unpaidCount += 1;
    } else {
      proBonoCount += 1;
    }

    rows.push({
      sessionId: session.id,
      clientId: session.data.clientId,
      date: session.data.date,
      dossierNumber: client.data.number,
      clientCode: client.data.code,
      protocolNo: session.data.protocolNo,
      protocolProvisional: session.data.protocolProvisional,
      paymentAmount,
      paymentStatus,
      paymentMethod,
    });
  }

  return {
    yearMonth,
    paidTotal,
    paidCount,
    unpaidTotal,
    unpaidCount,
    proBonoCount,
    totalSessions: rows.length,
    byMethod,
    rows,
  };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, \t, \r at start of cell)
 * and quotes cells containing delimiter/quote/newline characters.
 */
export function escapeCsvCell(value: string): string {
  const safe = FORMULA_INJECTION_RE.test(value) ? `'${value}` : value;
  if (CSV_QUOTE_NEEDED_RE.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Builds an anonymized financial CSV (UTF-8 BOM, `;` delimiter, `\r\n` CRLF).
 * Privacy invariant: Dosar column uses `#NNN` only; ZERO client code, ZERO clinical text.
 */
export function buildFinancialCsv(
  sessions: readonly SessionRecord[],
  clientsById: ReadonlyMap<string, ClientRecord>,
  opts?: { yearMonth?: string; clientId?: string },
): string {
  const matched = collectMatchingSessions(sessions, clientsById, opts);

  const lines: string[] = [
    ['Data', 'Dosar', 'Sumă (RON)', 'Status', 'Metodă'].map(escapeCsvCell).join(';'),
  ];

  for (const { session, client } of matched) {
    const { date, paymentAmount, paymentStatus, paymentMethod } = session.data;
    const amountForCsv = paymentStatus === 'pro_bono' ? '0' : String(paymentAmount);
    const statusLabel = STATUS_LABELS[paymentStatus];
    const methodLabel =
      paymentStatus === 'platita' && paymentMethod !== null ? METHOD_LABELS[paymentMethod] : '';

    const cells = [
      formatDateRo(date),
      formatDossierNumber(client.data.number),
      amountForCsv,
      statusLabel,
      methodLabel,
    ];
    lines.push(cells.map(escapeCsvCell).join(';'));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** The register of receipts, with names: it is meant for the accountant. */
export function buildReceiptsCsv(receipts: readonly ReceiptRecord[]): string {
  const rows = receipts.map(({ data }) => [
    data.series,
    String(data.number),
    data.date,
    data.payer,
    data.purpose,
    String(data.amount),
    data.cancelledOn ? 'Anulată la ' + data.cancelledOn : 'Emisă',
  ]);
  const header = ['Serie', 'Număr', 'Data', 'Plătitor', 'Reprezentând', 'Sumă (RON)', 'Stare'];
  return (
    '\uFEFF' +
    [header, ...rows].map((cells) => cells.map(escapeCsvCell).join(';') + '\r\n').join('')
  );
}

export function financialCsvFilename(opts?: {
  yearMonth?: string;
  dossierNumber?: number;
}): string {
  const dossierNumber = opts?.dossierNumber;
  const yearMonth = opts?.yearMonth;

  if (dossierNumber !== undefined && yearMonth) {
    const padded = String(dossierNumber).padStart(3, '0');
    return `financiar-dosar-${padded}-${yearMonth}.csv`;
  }
  if (dossierNumber !== undefined) {
    const padded = String(dossierNumber).padStart(3, '0');
    return `financiar-dosar-${padded}.csv`;
  }
  if (yearMonth) {
    return `financiar-${yearMonth}.csv`;
  }
  return 'financiar-complet.csv';
}
