/**
 * What the payroll run can print, and where each page is read from
 * (S4-WEB-158, on S4-API-143). The copies are the API's words for whose copy
 * a sheet is - the employee's or the office's - not anybody's role.
 */
export type PayslipPrintTarget =
  | { kind: 'one'; runId: string; payslipId: string; label: string }
  | { kind: 'run'; runId: string; label: string };

export const PAYSLIP_PRINT_LANGUAGES = ['en', 'ta', 'hi'] as const;
export const PAYSLIP_PRINT_COPIES = ['one', 'employee', 'office', 'both'] as const;
export interface PayslipPrintOptions {
  lang: (typeof PAYSLIP_PRINT_LANGUAGES)[number];
  copies: (typeof PAYSLIP_PRINT_COPIES)[number];
}

/** The API path a printable payslip page is read from. */
export function payslipPrintPath(target: PayslipPrintTarget, options: PayslipPrintOptions): string {
  const q = new URLSearchParams({ lang: options.lang, copies: options.copies }).toString();
  const run = `/v1/staff/payroll/${encodeURIComponent(target.runId)}`;
  return target.kind === 'one'
    ? `${run}/payslips/${encodeURIComponent(target.payslipId)}/document?${q}`
    : `${run}/document?${q}`;
}
