/**
 * Sales, commission and payouts in the studio, from this site's server to
 * the API (S4-PUB-07, ADR-0020). Three reads, one answer: the creator's sales
 * per course for a period, the commission a sale of each course takes now and
 * the rule behind it, and their payouts with settlement dates. No buyer
 * identity anywhere (C6) - the API sends none, and the readers below copy only
 * the fields the studio draws.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { apiFailure, asCreator } from './courses-bff.ts';
import { apiListQuery, isDay, listOf } from '../data/api-query.ts';

/** The ready-made periods, as buttons. "custom" is any two days the creator picks on the calendar. */
export const PERIODS = ['month', '30d', 'fy', 'all'] as const;
export type Preset = (typeof PERIODS)[number];
export type Period = Preset | 'custom';

/** A custom range: two YYYY-MM-DD days, from no later than to. */
export interface DayRange {
  from: string;
  to: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (d: string): boolean => DAY.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** A custom range read from the address, or null when it is not one. */
export function dayRange(from: unknown, to: unknown): DayRange | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !realDay(from) || !realDay(to) || from > to) return null;
  return { from, to };
}

export interface CourseSales {
  courseId: string;
  title: string;
  orderCount: number;
  refundedCount: number;
  salesPaise: number;
  refundsPaise: number;
  commissionPaise: number;
  commissionTaxPaise: number;
  netPaise: number;
}

export type CommissionScope = 'course' | 'creator' | 'category' | 'default';

export interface CourseCommission {
  entryId: string;
  courseId: string;
  title: string;
  rateBp: number;
  gstRateBp: number;
  scope: CommissionScope;
  promoLabel: string | null;
  until: string | null;
}

export type PayoutState = 'pending' | 'settled' | 'failed' | 'reversed';

export interface PayoutLine {
  state: PayoutState;
  settlementRef: string | null;
  settledOn: string | null;
  orderCount: number;
  salesPaise: number;
  commissionPaise: number;
  commissionTaxPaise: number;
  refundsPaise: number;
  netPaise: number;
  settledPaise: number | null;
}

export interface StudioSales {
  period: Period;
  from: string | null;
  to: string | null;
  courses: CourseSales[];
  total: CourseSales;
  commission: { defaultRateBp: number | null; courses: CourseCommission[] };
  payouts: { hasPayoutAccount: boolean; lines: PayoutLine[]; settledNetPaise: number; pendingNetPaise: number };
}

// ---------------------------------------------------------------- period

/** Today's date in India, YYYY-MM-DD. */
const indiaDay = (now: Date): string => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * The days a period covers, India time, both ends inclusive. "fy" is the
 * Indian financial year, April to March - the year a creator files in.
 */
export function periodRange(period: Preset, now: Date): { from: string | null; to: string | null } {
  const today = indiaDay(now);
  const [y, m] = today.split('-').map(Number) as [number, number];
  switch (period) {
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case '30d':
      return { from: indiaDay(new Date(now.getTime() - 29 * 86_400_000)), to: today };
    case 'fy':
      return { from: `${m >= 4 ? y : y - 1}-04-01`, to: today };
    case 'all':
      return { from: null, to: null };
  }
}

export const isPreset = (v: unknown): v is Preset => typeof v === 'string' && (PERIODS as readonly string[]).includes(v);

// ---------------------------------------------------------------- readers

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function readCourseSales(raw: unknown): CourseSales {
  const r = rec(raw);
  return {
    courseId: str(r['courseId']) ?? '',
    title: str(r['title']) ?? '',
    orderCount: num(r['orderCount']),
    refundedCount: num(r['refundedCount']),
    salesPaise: num(r['salesPaise']),
    refundsPaise: num(r['refundsPaise']),
    commissionPaise: num(r['commissionPaise']),
    commissionTaxPaise: num(r['commissionTaxPaise']),
    netPaise: num(r['netPaise']),
  };
}

const SCOPES: readonly CommissionScope[] = ['course', 'creator', 'category', 'default'];
const STATES: readonly PayoutState[] = ['pending', 'settled', 'failed', 'reversed'];

function readCommission(raw: unknown): CourseCommission | null {
  const r = rec(raw);
  const scope = SCOPES.find((s) => s === r['scope']);
  const entryId = str(r['entryId']);
  if (!scope || !entryId) return null;
  return {
    entryId,
    courseId: str(r['courseId']) ?? '',
    title: str(r['title']) ?? '',
    rateBp: num(r['rateBp']),
    gstRateBp: num(r['gstRateBp']),
    scope,
    promoLabel: str(r['promoLabel']),
    until: str(r['until']),
  };
}

function readLine(raw: unknown): PayoutLine | null {
  const r = rec(raw);
  const state = STATES.find((s) => s === r['state']);
  if (!state) return null;
  return {
    state,
    settlementRef: str(r['settlementRef']),
    settledOn: str(r['settledOn']),
    orderCount: num(r['orderCount']),
    salesPaise: num(r['salesPaise']),
    commissionPaise: num(r['commissionPaise']),
    commissionTaxPaise: num(r['commissionTaxPaise']),
    refundsPaise: num(r['refundsPaise']),
    netPaise: num(r['netPaise']),
    settledPaise: typeof r['settledPaise'] === 'number' ? (r['settledPaise']) : null,
  };
}

/** The three answers, reduced to what the studio draws. Exported for the tests. */
export function readStudioSales(period: Period, sales: unknown, commission: unknown, payouts: unknown): StudioSales {
  const s = rec(sales);
  const c = rec(commission);
  const p = rec(payouts);
  return {
    period,
    from: str(s['from']),
    to: str(s['to']),
    courses: list(s['courses']).map(readCourseSales),
    total: readCourseSales(s['total']),
    commission: {
      defaultRateBp: typeof c['defaultRateBp'] === 'number' ? (c['defaultRateBp']) : null,
      courses: list(c['courses']).map(readCommission).filter((x): x is CourseCommission => x !== null),
    },
    payouts: {
      hasPayoutAccount: p['hasPayoutAccount'] === true,
      lines: list(p['lines']).map(readLine).filter((x): x is PayoutLine => x !== null),
      settledNetPaise: num(p['settledNetPaise']),
      pendingNetPaise: num(p['pendingNetPaise']),
    },
  };
}

async function jsonOf(response: Response | null): Promise<unknown> {
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** The studio's Sales page, for one period. A learner account is refused before the API is asked. */
export async function studioSales(
  period: unknown,
  session: SessionCookies,
  ctx: BffContext,
  now = new Date(),
  custom: DayRange | null = null,
): Promise<BffResult> {
  // A custom period with no real range is refused, not quietly widened.
  if (period === 'custom' && !custom) return { status: 422, body: { error: 'fields' }, cookies: [] };
  const p: Period = period === 'custom' ? 'custom' : isPreset(period) ? period : 'month';
  const { from, to } = p === 'custom' && custom ? custom : periodRange(p === 'custom' ? 'month' : p, now);
  const query = new URLSearchParams();
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  const qs = query.toString();
  return asCreator(session, ctx, async (api) => {
    const [sales, commission, payouts] = await Promise.all([
      api('GET', `/v1/creator/payouts/sales${qs ? `?${qs}` : ''}`),
      api('GET', '/v1/creator/commission'),
      api('GET', '/v1/creator/payouts'),
    ]);
    for (const r of [sales, commission, payouts]) if (!r?.ok) return apiFailure(r);
    const body = readStudioSales(p, await jsonOf(sales), await jsonOf(commission), await jsonOf(payouts));
    return { status: 200, body: { ...body }, cookies: [] };
  });
}

// ------------------------------------------------- the tables (S4-PUB-23)

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pageMeta = (raw: Record<string, unknown>) => ({ total: n(raw['total']), page: n(raw['page']) || 1, pageSize: n(raw['pageSize']) || 20 });
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export const COURSE_SALES_SORTS = ['sales_desc', 'sales_asc', 'orders_desc', 'orders_asc', 'net_desc', 'net_asc', 'title_asc', 'title_desc'] as const;
export const salesCoursesQuery = (input: URLSearchParams): URLSearchParams => apiListQuery(input, COURSE_SALES_SORTS, { from: isDay, to: isDay });

/** One page of sales per course in a period. */
export async function salesCourses(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = salesCoursesQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/payouts/sales/courses?${q}`);
    if (r?.status === 422) return { status: 422, body: { error: 'fields' }, cookies: [] };
    if (!r?.ok) return apiFailure(r);
    const raw = obj(await jsonOf(r));
    const items = (Array.isArray(raw['items']) ? raw['items'] : []).map(readCourseSales);
    return { status: 200, body: { items, ...pageMeta(raw) }, cookies: [] };
  });
}

export const PAYOUT_LINE_SORTS = ['newest', 'oldest', 'net_desc', 'net_asc'] as const;
export const payoutLinesQuery = (input: URLSearchParams): URLSearchParams =>
  apiListQuery(input, PAYOUT_LINE_SORTS, { states: listOf('pending', 'settled', 'failed', 'reversed'), from: isDay, to: isDay });

/** One page of payout lines, with how many lines each state has. */
export async function payoutLines(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = payoutLinesQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/payouts/lines?${q}`);
    if (!r?.ok) return apiFailure(r);
    const raw = obj(await jsonOf(r));
    const items = (Array.isArray(raw['items']) ? raw['items'] : []).map(readLine).filter((l): l is PayoutLine => l !== null);
    const st = obj(obj(raw['facets'])['state']);
    return {
      status: 200,
      body: { items, ...pageMeta(raw), facets: { state: { pending: n(st['pending']), settled: n(st['settled']), failed: n(st['failed']), reversed: n(st['reversed']) } } },
      cookies: [],
    };
  });
}
