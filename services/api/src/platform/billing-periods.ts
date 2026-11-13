/**
 * The periods a school is billed for (owner, 2026-11-13, S4-PLT-69).
 *
 * A school is billed yearly, per term or monthly, in advance, on its own
 * billing year: the year starts on a month-day the platform sets ('06-01'),
 * and the terms start on their own month-days, three equal terms by default.
 * A school with no profile is billed monthly by calendar month, as before.
 *
 * Months are counted by calendar month, from the month a period starts to the
 * month the next one starts: June 15 to the next June 15 is twelve, and the
 * terms of a year always add up to twelve whatever their days. A piece of a
 * month before a boundary in the same month counts nothing; the month belongs
 * to the period that starts in it.
 *
 * Dates here are 'YYYY-MM-DD' strings, compared as strings.
 */
export type Cycle = 'yearly' | 'term' | 'monthly';

export interface BillingProfileShape {
  cycle: Cycle;
  /** 'MM-DD', a day from 1 to 28. */
  yearStart: string;
  /** 'MM-DD's, the first being yearStart, each in a month of its own. */
  termStarts: string[];
}

/** A school with no profile: monthly, by calendar month. */
export const CALENDAR_MONTHLY: BillingProfileShape = { cycle: 'monthly', yearStart: '01-01', termStarts: equalTerms('01-01') };

export const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])$/;

/** Three equal terms from the year start: four months each, on the same day. */
export function equalTerms(yearStart: string): string[] {
  const [m, d] = parts(yearStart);
  return [0, 4, 8].map((offset) => `${pad(((m - 1 + offset) % 12) + 1)}-${pad(d)}`);
}

/**
 * Why a set of term starts is not one, or null when it is: the first is the
 * year start, and each later one falls in a later month of the same billing
 * year, so every term is at least a month long.
 */
export function termProblem(yearStart: string, termStarts: string[]): string | null {
  if (termStarts.length < 2 || termStarts.length > 6) return 'A year has from two to six terms.';
  const bad = termStarts.find((t) => !MONTH_DAY.test(t));
  if (bad !== undefined) return `${bad} is not a month-day from 01 to 28, as MM-DD.`;
  if (termStarts[0] !== yearStart) return 'The first term starts on the year start.';
  const [ym] = parts(yearStart);
  const offsets = termStarts.map((t) => (parts(t)[0] - ym + 12) % 12);
  for (let i = 1; i < offsets.length; i += 1) {
    if (offsets[i]! <= offsets[i - 1]!) return 'Each term starts in a later month of the billing year than the one before.';
  }
  return null;
}

/** The month-days a cycle's periods start on. */
function startDays(profile: BillingProfileShape): string[] {
  if (profile.cycle === 'yearly') return [profile.yearStart];
  if (profile.cycle === 'term') return profile.termStarts;
  const d = parts(profile.yearStart)[1];
  return Array.from({ length: 12 }, (_, i) => `${pad(i + 1)}-${pad(d)}`);
}

/** The first day after `date` on which one of the profile's periods starts. */
export function nextBoundary(profile: BillingProfileShape, date: string): string {
  const year = Number(date.slice(0, 4));
  const days = startDays(profile);
  const candidates = [year, year + 1].flatMap((y) => days.map((md) => `${y}-${md}`)).filter((c) => c > date);
  return candidates.sort()[0]!;
}

/** Calendar months from the month of `start` to the month of `end`. */
export function monthsBetween(start: string, end: string): number {
  const index = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  return index(end) - index(start);
}

/** A period invoice already on record: its first and last day. */
export interface Covered {
  start: string;
  end: string;
}

/** A period to bill: first day, last day, and its months. */
export interface Period {
  start: string;
  end: string;
  months: number;
}

/**
 * The period a billing run for `month` ('YYYY-MM') makes for a school, or null
 * when every day of that month from its first is already billed.
 *
 * From the first day of the month not yet covered by a live period invoice,
 * to the profile's next boundary - so a school starting mid-year, or moving
 * from monthly to yearly, pays for the rest of its year, prorated, and no
 * month falls between two cycles. Cut short where a later invoice already
 * starts, so periods never overlap.
 */
export function periodFor(profile: BillingProfileShape, month: string, covered: Covered[]): Period | null {
  const first = `${month}-01`;
  const next = addMonths(first, 1);
  let start = first;
  for (;;) {
    for (let moved = true; moved; ) {
      moved = false;
      for (const c of covered) {
        if (c.start <= start && start <= c.end) {
          start = addDays(c.end, 1);
          moved = true;
        }
      }
    }
    if (start >= next) return null;
    let end = nextBoundary(profile, start);
    for (const c of covered) if (c.start > start && c.start < end) end = c.start;
    const months = monthsBetween(start, end);
    if (months > 0) return { start, end: addDays(end, -1), months };
    start = end;
  }
}

/** Before tax: per student, the yearly price over twelve for each month; per school, the monthly price for each. */
export function periodCharge(
  plan: { priceBasis: string; perStudentYearPaise: number; monthlyPaise: number },
  students: number,
  months: number,
): number {
  return plan.priceBasis === 'per_student_year'
    ? Math.round((students * plan.perStudentYearPaise * months) / 12)
    : plan.monthlyPaise * months;
}

/** A live period invoice priced per student, as a top-up reads it. */
export interface PaidPeriod {
  start: string;
  end: string;
  months: number;
  /** The most students the period is paid for so far, its top-ups included. */
  paidStudents: number;
  unitPaise: number;
}

/** A top-up to bill: the days it covers, the months charged, the students added, and the peak paid for after it. */
export interface TopUp {
  start: string;
  end: string;
  months: number;
  students: number;
  paidStudents: number;
  taxablePaise: number;
}

/** Whether `month` ('YYYY-MM') is one of the calendar months a period invoice charged. */
export function periodCountsMonth(period: { start: string; months: number }, month: string): boolean {
  const offset = monthsBetween(period.start, `${month}-01`);
  return offset >= 0 && offset < period.months;
}

/**
 * The top-up for a month a period charged, when the month's peak enrolled
 * count went above what the period is paid for: the students added, for the
 * month just ended and every month left in the period, at the period's price.
 * Null when the peak is no higher - a withdrawal never lowers what was paid,
 * and a pupil who left and came back is not counted twice.
 */
export function topUpFor(period: PaidPeriod, month: string, peak: number): TopUp | null {
  if (!periodCountsMonth(period, month) || peak <= period.paidStudents) return null;
  const first = `${month}-01`;
  const start = first > period.start ? first : period.start;
  const months = monthsBetween(first, addDays(period.end, 1));
  const students = peak - period.paidStudents;
  return {
    start,
    end: period.end,
    months,
    students,
    paidStudents: peak,
    taxablePaise: Math.round((students * period.unitPaise * months) / 12),
  };
}

/** The last day of `month` ('YYYY-MM'). */
export function lastDay(month: string): string {
  return addDays(addMonths(`${month}-01`, 1), -1);
}

/** The month before `month`, both 'YYYY-MM'. */
export function previousMonth(month: string): string {
  return addMonths(`${month}-01`, -1).slice(0, 7);
}

/** Today in India, where the schools are, as 'YYYY-MM-DD'. */
export function indiaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

function parts(monthDay: string): [number, number] {
  return [Number(monthDay.slice(0, 2)), Number(monthDay.slice(3, 5))];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}
