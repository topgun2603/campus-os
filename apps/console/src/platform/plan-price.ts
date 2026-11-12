import type { Strings } from '../i18n/strings.js';

/** Paise as rupees, Indian grouping: 1500000 is "₹15,000". */
export const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** A plan's price as a person reads it: per student per year, or per month. */
export function planPrice(
  plan: { priceBasis?: string; perStudentYearPaise?: number; monthlyPaise: number },
  t: Strings,
): string {
  return plan.priceBasis === 'per_student_year'
    ? t.platformTenants.perStudentYear(rupees(plan.perStudentYearPaise ?? 0))
    : t.platformTenants.perMonth(rupees(plan.monthlyPaise));
}
