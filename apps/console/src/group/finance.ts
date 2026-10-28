import type { FinanceLine, FinanceTotals, GroupFinance } from './finance.source.js';

/** The P&L's sections in statement order, as the API names them. */
export const SECTIONS = ['income', 'expense', 'restricted_funds'] as const;
export type Section = (typeof SECTIONS)[number];

/** The scope the screen shows: the group, or one campus by id. */
export const GROUP = 'group';

/**
 * Paise as rupees with Indian digit grouping, written out by hand rather than
 * through Intl so that it reads the same in every browser and in Hindi:
 * 1234567890 is "₹1,23,45,678.90", -70000 is "−₹700.00".
 */
export function inr(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = String(Math.floor(abs / 100));
  const fraction = String(abs % 100).padStart(2, '0');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '−' : ''}₹${grouped}.${fraction}`;
}

/** The lines of one section, in the order the API sent them. */
export function linesOf(totals: FinanceTotals, section: Section): FinanceLine[] {
  return totals.lines.filter((l) => l.section === section);
}

/**
 * Whether anything at all was recorded at any campus in the period: a line
 * with a number in any month, or a bill owed. A month of true zeros after a
 * campus began recording still counts - it is an answer, not an absence.
 */
export function anyRecorded(data: GroupFinance): boolean {
  return data.branches.some((b) => b.receivables !== null || b.months.some((m) => m.lines.some((l) => l.paise !== null)));
}

/** The statement for a scope: the group's, or one campus's; the group's if the campus has gone. */
export function statementFor(data: GroupFinance, scope: string) {
  const branch = data.branches.find((b) => b.branchId === scope);
  return branch
    ? { months: branch.months, total: branch.total, receivables: branch.receivables }
    : data.consolidated;
}

/** The share of a bucket in the whole, for a bar: 0 when there is nothing owed. */
export function share(part: number, whole: number): number {
  return whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;
}
