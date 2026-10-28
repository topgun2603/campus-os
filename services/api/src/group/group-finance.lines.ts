/**
 * The lines of the group P&L (S4-GRP-02), and the arithmetic that turns a
 * campus's monthly sums into its statement and the campuses into the group's.
 *
 * Pure, so the reconciliation it promises can be held by a test without a
 * database: the consolidated line is the campuses' lines added up, less the
 * eliminations, every time.
 *
 * **Figures come from records the school keeps, and nothing else.** Each line
 * names its source table in FinanceLine's description. A line whose category
 * has no source at all is never a number: `other_income` and `other_expenses`
 * are always "not recorded", because the school keeps no dated record of a
 * library fine's collection and no expense vouchers, and the double-entry
 * journal (0012) has no code that posts to it. A zero would read as "the
 * campus spent nothing on rent", which nobody knows.
 *
 * **A campus records a line from its first month.** Before the first payment,
 * payroll run, course sale or donation a campus ever recorded, its line is
 * "not recorded", not zero - a campus that started running payroll here in
 * June did not pay its staff nothing in May. From that month on, a month with
 * nothing in it is a true zero.
 */
export const FINANCE_SECTIONS = ['income', 'expense', 'restricted_funds'] as const;
export type FinanceSection = (typeof FINANCE_SECTIONS)[number];

/** Each line, its section, and the source it is read from (null: none). */
export const LINE_DEFS = [
  { key: 'fees_collected', section: 'income', source: 'payment' },
  { key: 'course_sales', section: 'income', source: 'course_order' },
  { key: 'other_income', section: 'income', source: null },
  { key: 'payroll', section: 'expense', source: 'payroll_run' },
  { key: 'platform_commission', section: 'expense', source: 'course_order' },
  { key: 'other_expenses', section: 'expense', source: null },
  { key: 'donations_campaign', section: 'restricted_funds', source: 'donation' },
  { key: 'donations_general', section: 'restricted_funds', source: 'donation' },
] as const;

export type FinanceLineKey = (typeof LINE_DEFS)[number]['key'];
export type FinanceSource = NonNullable<(typeof LINE_DEFS)[number]['source']>;
export const FINANCE_LINES = LINE_DEFS.map((d) => d.key) as unknown as readonly FinanceLineKey[];

export interface Line {
  key: FinanceLineKey;
  section: FinanceSection;
  paise: number | null;
  branchesRecorded: number;
}

export interface Totals {
  lines: Line[];
  incomePaise: number;
  expensesPaise: number;
  netPaise: number;
}

export interface Month extends Totals {
  month: string;
}

/** One campus's sum for one line in one month, as the database returns it. */
export interface Fact {
  branchId: string;
  key: FinanceLineKey;
  month: string;
  paise: number;
}

/** The first month a campus recorded anything from a source. */
export interface FirstMonth {
  branchId: string;
  source: FinanceSource;
  month: string;
}

export interface EliminationEntry {
  month: string;
  key: FinanceLineKey;
  paise: number;
}

/** Income, expenses and net over the recorded lines; restricted funds are in none of them. */
export function totalsOf(lines: Line[]): Totals {
  const sum = (section: FinanceSection) =>
    lines.filter((l) => l.section === section).reduce((n, l) => n + (l.paise ?? 0), 0);
  const incomePaise = sum('income');
  const expensesPaise = sum('expense');
  return { lines, incomePaise, expensesPaise, netPaise: incomePaise - expensesPaise };
}

/** One campus's months, from its facts and the first month of each source. */
export function campusMonths(months: readonly string[], facts: readonly Fact[], firsts: readonly FirstMonth[]): Month[] {
  const first = new Map(firsts.map((f) => [f.source, f.month]));
  const amount = new Map(facts.map((f) => [`${f.key}|${f.month}`, f.paise]));
  return months.map((month) => {
    const lines: Line[] = LINE_DEFS.map((def) => {
      const since = def.source ? first.get(def.source) : undefined;
      const recorded = since !== undefined && since <= month;
      return {
        key: def.key,
        section: def.section,
        paise: recorded ? (amount.get(`${def.key}|${month}`) ?? 0) : null,
        branchesRecorded: recorded ? 1 : 0,
      };
    });
    return { month, ...totalsOf(lines) };
  });
}

/**
 * A line added up over months, or over campuses: the recorded amounts summed,
 * null when none of them is recorded. `branchesRecorded` is the most campuses
 * any one month had - over months it is still a count of campuses.
 */
function addLines(groups: readonly Line[][], over: 'months' | 'campuses'): Line[] {
  return LINE_DEFS.map((def, i) => {
    const these = groups.map((lines) => lines[i] as Line);
    const recorded = these.filter((l) => l.paise !== null);
    return {
      key: def.key,
      section: def.section,
      paise: recorded.length ? recorded.reduce((n, l) => n + (l.paise as number), 0) : null,
      branchesRecorded:
        over === 'campuses'
          ? these.reduce((n, l) => n + l.branchesRecorded, 0)
          : these.reduce((n, l) => Math.max(n, l.branchesRecorded), 0),
    };
  });
}

/** The period: each line over its months. */
export function periodTotal(months: readonly Month[]): Totals {
  return totalsOf(addLines(months.map((m) => m.lines), 'months'));
}

/**
 * The group's months: for each month, the campuses' lines added up, less the
 * eliminations for that month and line. An elimination only ever reduces a
 * line that some campus recorded.
 */
export function consolidate(
  months: readonly string[],
  campuses: readonly Month[][],
  eliminations: readonly EliminationEntry[],
): Month[] {
  return months.map((month, m) => {
    const summed = addLines(campuses.map((c) => (c[m] as Month).lines), 'campuses');
    const lines = summed.map((line) => {
      const out = eliminations
        .filter((e) => e.month === month && e.key === line.key)
        .reduce((n, e) => n + e.paise, 0);
      return line.paise === null ? line : { ...line, paise: line.paise - out };
    });
    return { month, ...totalsOf(lines) };
  });
}

/** The ages of what is owed, in paise. */
export interface Ageing {
  asOf: string;
  notDuePaise: number;
  days1To30Paise: number;
  days31To60Paise: number;
  days61To90Paise: number;
  over90Paise: number;
  totalPaise: number;
}

const BUCKETS = ['notDuePaise', 'days1To30Paise', 'days31To60Paise', 'days61To90Paise', 'over90Paise'] as const;

/** The campuses' receivables added up; null when none of them had issued a bill. */
export function addAgeing(asOf: string, each: readonly (Ageing | null)[]): Ageing | null {
  const recorded = each.filter((a): a is Ageing => a !== null);
  if (!recorded.length) return null;
  const out: Ageing = { asOf, notDuePaise: 0, days1To30Paise: 0, days31To60Paise: 0, days61To90Paise: 0, over90Paise: 0, totalPaise: 0 };
  for (const a of recorded) {
    for (const b of BUCKETS) out[b] += a[b];
    out.totalPaise += a.totalPaise;
  }
  return out;
}

/** A paise sum from Postgres (bigint arrives as text), refused if a double cannot hold it exactly. */
export function paiseOf(value: string | number | null | undefined): number {
  const n = Number(value ?? 0);
  if (!Number.isSafeInteger(n)) throw new Error(`A paise amount is not a safe integer: ${String(value)}`);
  return n;
}
