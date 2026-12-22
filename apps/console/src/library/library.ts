import type { CopyView, LoanView, TitleView } from './library.source.js';

/**
 * ₹ for whole paise, with the paise only when there are some: 150 is ₹1.50 and
 * 112000 is ₹1,120. Not money.ts's rupees(), which rounds to whole rupees and
 * would show a 50 paise a day fine as ₹0.
 */
export function paise(value: number): string {
  const whole = Math.trunc(value / 100);
  const part = Math.abs(value % 100);
  const grouped = whole.toLocaleString('en-IN');
  return part === 0 ? `₹${grouped}` : `₹${grouped}.${String(part).padStart(2, '0')}`;
}

/** The first copy on the shelf, or null: what a one-tap issue from the catalogue uses. */
export function shelfCopy(title: Pick<TitleView, 'copies'>): CopyView | null {
  return title.copies.find((c) => c.status === 'available') ?? null;
}

/** Whether a loan still out is past its due day. */
export function isOverdue(loan: Pick<LoanView, 'returnedOn' | 'daysOverdue'>): boolean {
  return loan.returnedOn === null && loan.daysOverdue > 0;
}

/** Where a title stands, as data - the screen words it. */
export type TitleStanding = 'available' | 'allOut' | 'none';

export function titleStanding(title: Pick<TitleView, 'copyCount' | 'availableCount'>): TitleStanding {
  if (title.copyCount === 0) return 'none';
  return title.availableCount > 0 ? 'available' : 'allOut';
}

// ------------------------------------------------------------ upkeep (S4-WEB-145)

const ACCESSION = /^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$/;

/**
 * Accession numbers typed into one box: commas, semicolons, spaces or new lines
 * between them. Null when any is malformed, so the form says so before sending.
 */
export function accessionList(text: string): string[] | null {
  const parts = text
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.every((p) => ACCESSION.test(p)) ? parts : null;
}

/**
 * Rupees typed as text to whole paise: "350" is 35000 and "350.5" 35050.
 * Blank is null (no price recorded); anything else that is not money is NaN.
 */
export function rupeesToPaise(text: string): number | null {
  const v = text.trim().replace(/[₹,\s]/g, '');
  if (v === '') return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return Number.NaN;
  const [whole, part = ''] = v.split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}

/** Paise back to the text a price box starts with: 35050 is "350.50", 35000 "350". */
export function paiseToRupees(value: number | null): string {
  if (value === null) return '';
  const part = value % 100;
  return part === 0 ? String(value / 100) : `${Math.trunc(value / 100)}.${String(part).padStart(2, '0')}`;
}

export const CATALOGUE_FIELDS = ['title', 'author', 'isbn', 'subject', 'language', 'accessionNo', 'price'] as const;
export type CatalogueField = (typeof CATALOGUE_FIELDS)[number];

/** What a school's own sheet tends to call each column, flattened (lower case, letters and digits). */
export const CATALOGUE_ALIASES: Readonly<Record<CatalogueField, readonly string[]>> = {
  accessionNo: ['accessionno', 'accessionnumber', 'accession', 'accno', 'accnumber', 'barcode', 'copyno'],
  title: ['title', 'booktitle', 'bookname', 'name', 'book'],
  author: ['author', 'authors', 'writer', 'by'],
  isbn: ['isbn', 'isbn13', 'isbn10'],
  subject: ['subject', 'category', 'genre', 'classification'],
  language: ['language', 'lang', 'medium'],
  price: ['price', 'cost', 'mrp', 'rate', 'amount'],
};

export const CATALOGUE_MAX_ROWS = 5000;

export interface CatalogueRow {
  title: string;
  author?: string;
  isbn?: string;
  subject?: string;
  language?: string;
  accessionNo: string;
  pricePaise?: number;
}

/**
 * A sheet's rows as the import sends them, through the columns chosen for each
 * field. A price that is not money is sent without one rather than refusing the
 * row: the price is optional, and the API checks everything else row by row.
 */
export function catalogueRows(
  rows: readonly { cells: readonly string[] }[],
  columns: readonly (CatalogueField | null)[],
): CatalogueRow[] {
  const at = (cells: readonly string[], field: CatalogueField) => {
    const i = columns.indexOf(field);
    return i < 0 ? '' : (cells[i] ?? '').trim();
  };
  return rows.map(({ cells }) => {
    const out: CatalogueRow = { title: at(cells, 'title'), accessionNo: at(cells, 'accessionNo') };
    for (const field of ['author', 'isbn', 'subject', 'language'] as const) {
      const v = at(cells, field);
      if (v) out[field] = v;
    }
    const price = rupeesToPaise(at(cells, 'price'));
    if (price !== null && !Number.isNaN(price)) out.pricePaise = price;
    return out;
  });
}

/** The header row and two example rows a school can fill in. */
export function catalogueTemplate(): string {
  return [
    'Accession no,Title,Author,ISBN,Subject,Language,Price',
    'ACC-0001,Wings of Fire,A. P. J. Abdul Kalam,978-81-7371-146-6,Biography,English,350',
    'ACC-0002,Wings of Fire,A. P. J. Abdul Kalam,978-81-7371-146-6,Biography,English,350',
  ].join('\r\n');
}
