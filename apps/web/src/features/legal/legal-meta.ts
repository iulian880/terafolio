import { LEGAL_VERSION } from '@terafolio/shared';
import { t } from '../../text/ro';

export type LegalDocId = 'termeni' | 'confidentialitate' | 'acord-prelucrare';

export const LEGAL_TITLES: Record<LegalDocId, string> = {
  termeni: t.legal.terms,
  confidentialitate: t.legal.privacy,
  'acord-prelucrare': t.legal.dpa,
};

/** Where an account goes after unlocking while it has not accepted the documents in force. */
export const TERMS_UPDATE_ROUTE = '/documente-actualizate';

/** Public addresses of the legal documents, readable with or without an account. */
export const LEGAL_PATHS = {
  termeni: '/termeni',
  confidentialitate: '/confidentialitate',
  'acord-prelucrare': '/acord-prelucrare',
} as const satisfies Record<LegalDocId, string>;

export const LEGAL_IDS = Object.keys(LEGAL_PATHS) as LegalDocId[];

export function legalDocAt(pathname: string): LegalDocId | null {
  return LEGAL_IDS.find((id) => LEGAL_PATHS[id] === pathname) ?? null;
}

export function isLegalPath(pathname: string): boolean {
  return legalDocAt(pathname) !== null;
}

/**
 * The terms section that lists the clauses needing express acceptance (art. 1203 Cod civil).
 * The second consent box cites it by number, and a test keeps the two in step.
 */
export const EXPRESS_CLAUSES_SECTION = 18;

const VERSION_DATE = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** „17 decembrie 2026” for the version in force. */
export function legalVersionLabel(version: string = LEGAL_VERSION): string {
  return VERSION_DATE.format(new Date(`${version}T00:00:00Z`));
}
