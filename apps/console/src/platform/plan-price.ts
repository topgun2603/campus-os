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

type Priced = { id: string; priceBasis?: string; perStudentYearPaise?: number; monthlyPaise: number };

/** A plan's price on its own basis, for putting plans in order. */
export const listPrice = (p: Priced): number => (p.priceBasis === 'per_student_year' ? (p.perStudentYearPaise ?? 0) : p.monthlyPaise);

/** Cheapest first: the order packages are shown in everywhere. */
export const byPrice = <P extends Priced>(plans: readonly P[]): P[] => [...plans].sort((a, b) => listPrice(a) - listPrice(b));

/** Each plan's colour, by its place in price order - the same colour on its Plans card and wherever it is chosen. */
export const PLAN_TONES = [
  'from-[#2563EB] via-[#1D4ED8] to-[#1E3A8A]',
  'from-[#9333EA] via-[#7E22CE] to-[#4C1D95]',
  'from-[#F59E0B] via-[#EA580C] to-[#9A3412]',
  'from-[#10B981] via-[#059669] to-[#065F46]',
  'from-[#F43F5E] via-[#E11D48] to-[#881337]',
  'from-[#06B6D4] via-[#0891B2] to-[#155E75]',
];

/** The colour of the plan with this id among these plans. */
export function planTone(plans: readonly Priced[], id: string): string {
  const at = byPrice(plans).findIndex((p) => p.id === id);
  return PLAN_TONES[Math.max(0, at) % PLAN_TONES.length] ?? PLAN_TONES[0]!;
}
