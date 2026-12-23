/**
 * What the pupil's Fees tab can print, and where each page is read from
 * (S4-WEB-148). The copies are the API's words for whose copy a sheet is -
 * the family's or the office's - not anybody's role.
 */
/** What to print. */
export type PrintDoc =
  | { kind: 'bill'; invoiceId: string; label: string }
  | { kind: 'year'; studentId: string; academicYear: string; label: string }
  | { kind: 'receipt'; paymentId: string; label: string };

export const PRINT_LANGUAGES = ['en', 'ta', 'hi'] as const;
export const PRINT_COPIES = ['one', 'parent', 'school', 'both'] as const;
export interface PrintOptions {
  lang: (typeof PRINT_LANGUAGES)[number];
  copies: (typeof PRINT_COPIES)[number];
}

/** The API path a printable page is read from. */
export function printPath(doc: PrintDoc, options: PrintOptions): string {
  const q = new URLSearchParams({ lang: options.lang, copies: options.copies });
  if (doc.kind === 'bill') return `/v1/finance/invoices/${encodeURIComponent(doc.invoiceId)}/document?${q.toString()}`;
  if (doc.kind === 'receipt') return `/v1/finance/payments/${encodeURIComponent(doc.paymentId)}/receipt?${q.toString()}`;
  q.set('academicYear', doc.academicYear);
  return `/v1/finance/students/${encodeURIComponent(doc.studentId)}/bills/document?${q.toString()}`;
}
