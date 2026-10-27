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

/** What a stock line says: working over held, and whether anything is down. */
export function stockStanding(a: { totalQty: number; workingQty: number }): 'allWorking' | 'someDown' | 'noneHeld' {
  if (a.totalQty === 0) return 'noneHeld';
  return a.workingQty === a.totalQty ? 'allWorking' : 'someDown';
}
