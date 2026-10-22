/**
 * The load model's numbers, and where each one comes from.
 *
 * Pure - no k6 imports - so `node --test load/test` can check the arithmetic
 * and the README cannot drift from the code without a test noticing.
 *
 * Only one number here has a source: the blueprint's "exam-result
 * publication and the fee due date each run roughly 50x normal traffic"
 * (docs/stack-blueprint.html, section 9, Testing). Everything else is an
 * assumption about how Indian families use a school app, written down so it
 * can be argued with. The handoff has no non-functional numbers at all.
 */

/** The blueprint's figure. Overridable per run with SPIKE=, to step towards it. */
export const SPIKE = 50;

/**
 * One school, as the load seed builds it (services/api/src/scripts/load-seed.ts):
 * twelve grades of four sections of twenty-five. Five admissions are four
 * families, so one family in four has two children at the school.
 */
export const SCHOOL = {
  students: 1200,
  families: 960,
  childrenPerFamily: 1200 / 960,
  accountsStaff: 4,
};

/** The hours parents use the app on a school day: 07:00 to 21:00. */
export const ACTIVE_SECONDS = 14 * 3600;

/**
 * A normal school day, per school. ASSUMPTIONS.
 *
 *   appOpensPerFamilyPerDay   2   Attendance alert in the morning, homework
 *                                 or a message in the evening.
 *   financeViewsPerStaffPerDay 12 An accounts clerk looking at arrears or the
 *                                 collection summary about once an hour.
 *   paymentDays               60  A quarterly instalment, paid by every family
 *                                 at some point across roughly sixty school days.
 */
export const NORMAL_DAY = {
  appOpensPerFamilyPerDay: 2,
  financeViewsPerStaffPerDay: 12,
  paymentDays: 60,
};

/**
 * Journeys started per second, per school, averaged over the active hours
 * of a normal day. "Normal" in "50x normal" means this.
 */
export const BASELINE_PER_SECOND = {
  parentAppOpen: (SCHOOL.families * NORMAL_DAY.appOpensPerFamilyPerDay) / ACTIVE_SECONDS,
  staffFinanceView: (SCHOOL.accountsStaff * NORMAL_DAY.financeViewsPerStaffPerDay) / ACTIVE_SECONDS,
  paymentStart: SCHOOL.families / NORMAL_DAY.paymentDays / ACTIVE_SECONDS,
};

/**
 * A bottom-up estimate of each spike, to check the blueprint's 50x against.
 * ASSUMPTIONS, and the reason the model runs 50x rather than these: they
 * land within a factor of two of it (results day 1.5x below, payments level
 * with it), so the blueprint's figure is plausible and is the one with a
 * source.
 *
 * Results day: the push lands; 85% of families open the app within thirty
 * minutes, 1.4 times each (two parents, a second look), and the first ten
 * minutes run at twice the half-hour average.
 *
 * Fee deadline: 30% of families pay on the last day, 20% of those in the
 * peak evening hour.
 */
export const BOTTOM_UP = {
  resultsPeakPerSecond: ((SCHOOL.families * 0.85 * 1.4) / 1800) * 2,
  feePeakPaymentsPerSecond: (SCHOOL.families * 0.3 * 0.2) / 3600,
};

/**
 * What a journey does, and how long it holds a VU. Seconds.
 *
 * `maxSeconds` sizes the VU pool: an arrival-rate executor starts journeys
 * on schedule whatever the server is doing, and needs a free VU to start
 * one. If latency grows until the pool runs out, k6 reports dropped
 * iterations - which is a failed run, not a load-generator problem.
 */
export const JOURNEYS = {
  // refresh (most opens), children, glance at a child's results 10% of the time
  parentAppOpen: { meanSeconds: 4, maxSeconds: 25 },
  // refresh, children, read each child's results (8-20s each), 30% come
  // back 30-90s later and pull to refresh
  parentResults: { meanSeconds: 35, maxSeconds: 140 },
  // collection summary then a page of arrears, read for 5-15s
  staffFinanceView: { meanSeconds: 12, maxSeconds: 30 },
  // a page of arrears, find the family, open the payment; in stub mode,
  // wait out a checkout and deliver the aggregator's webhook
  paymentStart: { meanSeconds: 20, maxSeconds: 90 },
};

/**
 * The share of app opens that start with a token refresh. The access token
 * lives fifteen minutes; an app opened after a gap longer than that
 * refreshes first. ASSUMPTION: most opens on a normal day follow a gap of
 * hours, and nearly every results-day open follows the push.
 */
export const COLD_START = {
  normal: 0.8,
  resultsDay: 0.95,
  feeDeadline: 0.8,
};

/**
 * The shape of each run, as multiples of the baseline over time.
 *
 * `full` is the model. `smoke` is the same shape squeezed into ninety
 * seconds, to prove the scripts work - its numbers are not a capacity
 * result and the README says so.
 *
 * Results day: the push lands within a couple of minutes, families read for
 * a quarter of an hour, and interest decays over the next half hour.
 * Fee deadline: a slower build through the last evening, a long plateau
 * while families pay after work, and a drop at the cut-off.
 */
export const PROFILES = {
  baseline: {
    full: [{ seconds: 600, from: 1, to: 1 }],
    smoke: [{ seconds: 60, from: 1, to: 1 }],
  },
  resultsDay: {
    full: [
      { seconds: 300, from: 1, to: 1 },
      { seconds: 120, from: 1, to: SPIKE },
      { seconds: 900, from: SPIKE, to: SPIKE },
      { seconds: 900, from: SPIKE, to: 10 },
      { seconds: 300, from: 10, to: 1 },
    ],
    smoke: [
      { seconds: 15, from: 1, to: 1 },
      { seconds: 15, from: 1, to: SPIKE },
      { seconds: 45, from: SPIKE, to: SPIKE },
      { seconds: 15, from: SPIKE, to: 1 },
    ],
  },
  feeDeadline: {
    full: [
      { seconds: 300, from: 1, to: 1 },
      { seconds: 600, from: 1, to: SPIKE },
      { seconds: 1800, from: SPIKE, to: SPIKE },
      { seconds: 600, from: SPIKE, to: 1 },
    ],
    smoke: [
      { seconds: 15, from: 1, to: 1 },
      { seconds: 15, from: 1, to: SPIKE },
      { seconds: 45, from: SPIKE, to: SPIKE },
      { seconds: 15, from: SPIKE, to: 1 },
    ],
  },
};

/**
 * A profile with the spike replaced, for SPIKE=10 runs that step up to 50.
 * Multiples of 1 stay 1, the peak becomes `spike`, and the decay's
 * intermediate 10x is scaled in proportion.
 */
export function withSpike(stages, spike) {
  const scale = (m) => (m === 1 ? 1 : (m / SPIKE) * spike);
  return stages.map((s) => ({ seconds: s.seconds, from: scale(s.from), to: scale(s.to) }));
}

/**
 * k6 `ramping-arrival-rate` stages for a journey.
 *
 * Per hour, because the per-school rates are small - a normal day opens the
 * app once every 26 seconds - and k6 wants whole numbers of iterations per
 * time unit. Per hour keeps three significant figures; per second would
 * round a school's whole baseline to zero.
 *
 * `minus` takes a constant multiple off every stage, for a spike journey
 * that runs on top of the normal one: results day is the ordinary 1x of app
 * opens plus 49x of results checks, which is 50x in all.
 */
export function arrivalStages(perSecond, stages, { schools = 1, minus = 0 } = {}) {
  const perHour = (multiple) => Math.max(0, Math.round(perSecond * 3600 * schools * (multiple - minus)));
  return {
    startRate: perHour(stages[0].from),
    timeUnit: '1h',
    stages: stages.map((s) => ({ duration: `${s.seconds}s`, target: perHour(s.to) })),
  };
}

/** The highest rate a profile reaches, journeys per second. */
export function peakPerSecond(perSecond, stages, { schools = 1, minus = 0 } = {}) {
  const top = Math.max(...stages.flatMap((s) => [s.from, s.to]));
  return perSecond * schools * Math.max(0, top - minus);
}

/**
 * VUs for an arrival-rate scenario: enough to start every journey on time
 * while each lasts its longest, plus a little headroom.
 */
export function vusFor(journey, peak) {
  return {
    preAllocatedVUs: Math.ceil(peak * journey.meanSeconds) + 2,
    maxVUs: Math.ceil(peak * journey.maxSeconds) + 5,
  };
}

/**
 * A k6 scenario for one journey over one profile: the arrival stages, a VU
 * pool sized for them, and long enough to finish journeys in flight when
 * the profile ends.
 */
export function arrivalScenario(execName, journey, perSecond, stages, { schools = 1, minus = 0 } = {}) {
  return {
    executor: 'ramping-arrival-rate',
    exec: execName,
    ...arrivalStages(perSecond, stages, { schools, minus }),
    ...vusFor(journey, peakPerSecond(perSecond, stages, { schools, minus })),
    gracefulStop: `${journey.maxSeconds}s`,
  };
}

/**
 * The most VUs a set of scenarios can use at once. Computed where the
 * scenarios are built: inside setup() k6 hands back its own view of
 * `options`, and the per-scenario VU counts are not on it.
 */
export const totalVUs = (scenarios) =>
  Object.keys(scenarios).reduce((n, key) => n + (scenarios[key].maxVUs ?? 0), 0);

/** Seconds a profile runs. */
export const durationOf = (stages) => stages.reduce((n, s) => n + s.seconds, 0);

/**
 * Pass/fail. ASSUMPTIONS: there is no SLO in the handoff or the blueprint,
 * so these are what a parent on a mid-range Android phone on 4G would call
 * working - a results screen inside a second including the network, which
 * leaves the API half of it. Failing any of them fails the run.
 */
export const THRESHOLDS = {
  // Errors. Expected refusals (a 501 with no aggregator configured, a 409
  // for an invoice already paid) are marked expected per request and do
  // not count here.
  http_req_failed: ['rate<0.01'],
  checks: ['rate>0.99'],
  // A journey k6 could not start because every VU was busy: the server got
  // slow enough to exhaust a pool sized for the model's own think times.
  dropped_iterations: ['count<1'],
  // A refresh token refused: a rotation lost to a timeout, or reuse
  // detection firing. Either way a parent would be signed out.
  sessions_lost: ['count<1'],

  'http_req_duration{name:POST /v1/auth/refresh}': ['p(95)<500', 'p(99)<1500'],
  'http_req_duration{name:GET /v1/me/children}': ['p(95)<300', 'p(99)<1000'],
  'http_req_duration{name:GET /v1/exams/results}': ['p(95)<500', 'p(99)<1500'],
  'http_req_duration{name:GET /v1/finance/collection}': ['p(95)<1000'],
  'http_req_duration{name:GET /v1/finance/outstanding}': ['p(95)<1000'],
  // Includes the aggregator's round trip when one is configured.
  'http_req_duration{name:POST /v1/payments/orders}': ['p(95)<1500'],
  'http_req_duration{name:GET /v1/payments/:id}': ['p(95)<300'],
  // Razorpay gives a webhook five seconds; this leaves most of that spare.
  'http_req_duration{name:POST /v1/public/payments/razorpay/webhook}': ['p(95)<1000'],
};
