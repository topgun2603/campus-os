/** What the studio's Sales page says (S4-PUB-07). English, as the studio is. */
const dateOf = (iso: string): string => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

const en = {
  title: 'Sales and payouts',
  body: 'What each course sold, what the platform kept, and what reached your bank. Buyers are never shown.',
  period: { month: 'This month', '30d': 'Last 30 days', fy: 'This financial year', all: 'All time', custom: 'Custom dates' } as Record<string, string>,
  periodLabel: 'Period',
  rangeLabel: (from: string, to: string) => (from === to ? dateOf(from) : `${dateOf(from)} – ${dateOf(to)}`),
  rangeTitle: 'Pick your dates',
  rangeHint: 'Tap the first day, then the last. One day is fine too.',
  rangePicked: 'No days picked yet',
  rangeApply: 'Show sales',
  rangeClear: 'Clear',
  // Totals
  gross: 'Sales',
  grossHint: (n: number) => `${n} ${n === 1 ? 'sale' : 'sales'}, GST included`,
  refunds: 'Refunds',
  refundsHint: (n: number) => (n === 0 ? 'None refunded' : `${n} refunded in full`),
  commission: 'Platform commission',
  commissionHint: (gst: string) => `plus ${gst} GST on it`,
  net: 'Yours',
  netHint: 'After refunds, commission and its GST',
  // Per course
  byCourse: 'By course',
  colCourse: 'Course',
  colSales: 'Sales',
  colRefunds: 'Refunds',
  colCommission: 'Commission + GST',
  colNet: 'Yours',
  // The tables (S4-PUB-23)
  colOrders: 'Orders',
  colPaidOn: 'Paid on',
  colState: 'State',
  colBank: 'Bank received',
  searchCourses: 'Search courses',
  refundedCount: (n: number) => `${n} refunded`,
  noSalesTitle: 'No sales in this period',
  noSalesBody: 'Pick a longer period above, or check back once learners buy.',
  payoutsEmptyTitle: 'No payouts yet',
  pendingShort: 'Not yet paid out',
  failedShort: 'Transfer failed',
  dayOf: (on: string) => dateOf(on),
  salesCount: (n: number) => `${n} ${n === 1 ? 'sale' : 'sales'}`,
  emptyTitle: 'No sales in this period',
  emptyBody: 'When a learner buys one of your courses, the sale shows here the same day. Try a longer period.',
  // Commission
  rateTitle: 'Your commission now',
  rateBody: (pct: string | null) =>
    pct
      ? `The platform keeps ${pct} of a course’s price before GST, unless a rule below says otherwise. A change only reaches sales made after it.`
      : 'A change to a rate only reaches sales made after it.',
  rateScope: {
    course: 'Set for this course',
    creator: 'Set for you',
    category: 'Set for its category',
    default: 'Standard rate',
  } as Record<string, string>,
  promoUntil: (label: string, until: string) => `${label}, until ${dateOf(until)}`,
  until: (until: string) => `Until ${dateOf(until)}`,
  rateGst: (pct: string) => `+ ${pct} GST`,
  rateEmpty: 'Your courses show here once one is in the marketplace.',
  // Payouts
  payoutsTitle: 'Payouts',
  payoutsBody: 'Route pays your share to your bank on its own cycle. Each payout lists the sales it covered.',
  noAccount: 'No bank account on file yet, so nothing can be paid out. Finish your KYC to add one.',
  finishKyc: 'Finish KYC',
  payoutState: { pending: 'On its way', settled: 'Paid', failed: 'Failed', reversed: 'Reversed' } as Record<string, string>,
  pendingLine: 'Not yet paid out',
  failedLine: 'Transfer failed - we are looking into it',
  settledOn: (on: string) => `Paid on ${dateOf(on)}`,
  bankSaid: (amount: string) => `Bank received ${amount}`,
  payoutSales: (n: number) => `${n} ${n === 1 ? 'sale' : 'sales'}`,
  payoutsEmpty: 'No payouts yet. Your first one follows your first sale.',
  settledTotal: 'Paid to you',
  pendingTotal: 'On its way',
  // States
  loadErrorTitle: 'Your sales did not load',
  loadErrorBody: 'Something went wrong on our side. Your sales and payouts are safe; try again in a moment.',
  retry: 'Try again',
  dateOf,
};

export type SalesStrings = typeof en;

export function salesStrings(): SalesStrings {
  return en;
}
