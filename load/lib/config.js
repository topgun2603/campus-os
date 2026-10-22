import { SharedArray } from 'k6/data';
import exec from 'k6/execution';
import { PROFILES, SPIKE, withSpike } from './model.js';

/**
 * Everything a run is told from outside, in one place. Every variable is
 * listed in load/README.md.
 */

const env = (name, fallback) => {
  const value = __ENV[name];
  return value === undefined || value === '' ? fallback : value;
};

export const BASE_URL = env('BASE_URL', 'http://localhost:3000').replace(/\/+$/, '');

/** `smoke` by default, so that a run nobody configured is a small one. */
export const PROFILE = env('PROFILE', 'smoke');
if (PROFILE !== 'smoke' && PROFILE !== 'full') {
  throw new Error(`PROFILE must be smoke or full (got ${PROFILE}).`);
}

export const SPIKE_MULTIPLE = Number(env('SPIKE', String(SPIKE)));
if (!(SPIKE_MULTIPLE >= 1)) throw new Error(`SPIKE must be a number of at least 1 (got ${__ENV.SPIKE}).`);

/**
 * How payment initiation is answered by the target.
 *
 *   unconfigured   No aggregator keys (every local machine): the API reads the
 *                  invoice, opens a pending payment, fails to create the
 *                  order and rolls back - 501. The model measures that.
 *   stub           The API is pointed at load/razorpay-stub.mjs. Orders
 *                  succeed against a fake aggregator, and the journey then
 *                  plays Razorpay and delivers a signed capture webhook.
 *                  Money cannot move: there is no aggregator.
 *   razorpay-test  A real Razorpay test-mode account. Orders are created
 *                  there; no webhook is forged, because that would credit
 *                  an invoice the sandbox never captured. The run stops on
 *                  the first order answered with a live key.
 */
export const PAYMENTS = env('PAYMENTS', 'unconfigured');
if (!['unconfigured', 'stub', 'razorpay-test'].includes(PAYMENTS)) {
  throw new Error(`PAYMENTS must be unconfigured, stub or razorpay-test (got ${PAYMENTS}).`);
}

export const WEBHOOK_SECRET = env('WEBHOOK_SECRET', '');
if (PAYMENTS === 'stub' && !WEBHOOK_SECRET) {
  throw new Error('PAYMENTS=stub needs WEBHOOK_SECRET, the same value as the API’s RAZORPAY_WEBHOOK_SECRET.');
}

export function stagesFor(profileName) {
  return withSpike(PROFILES[profileName][PROFILE], SPIKE_MULTIPLE);
}

/**
 * The sessions the load seed wrote, shared across VUs rather than copied
 * into each - a full run has thousands of VUs and the file has a token per
 * VU.
 *
 * `read` is a closure over k6's `open`, built in the entry script: `open`
 * only exists in the init context and resolves paths from the script that
 * calls it.
 */
export function loadSessions(read) {
  const parse = () => JSON.parse(read());
  const parents = new SharedArray('parents', () => parse().parents);
  const staff = new SharedArray('staff', () => parse().staff);
  const schools = new SharedArray('schools', () => parse().schools);
  return { parents, staff, schools };
}

/** The number of schools the run models: as many as were seeded, unless told. */
export function schoolsFor(sessions) {
  return Number(env('SCHOOLS', String(sessions.schools.length)));
}

/**
 * The session a VU owns for the whole run.
 *
 * Owned, never shared: a refresh token is single use, and two VUs rotating
 * one token would each present a token the other had spent - which the API
 * treats as theft and answers by signing that person out everywhere.
 */
export function sessionSlot(pool, label) {
  const id = exec.vu.idInTest;
  if (id > pool.length) {
    exec.test.abort(
      `VU ${id} has no ${label} session of its own (the file has ${pool.length}). ` +
        'Rerun the load seed with a larger --sessions; setup() prints how many this run needs.',
    );
  }
  return pool[id - 1];
}

/**
 * Called from setup(): refuses a run that would share sessions, and says
 * what it is about to do.
 */
export function preflight(vus, sessions, schools) {
  const lines = [
    `target      ${BASE_URL}`,
    `profile     ${PROFILE}, spike ${SPIKE_MULTIPLE}x, ${schools} school(s), payments ${PAYMENTS}`,
    `VUs         up to ${vus}; sessions on file: ${sessions.parents.length} parent, ${sessions.staff.length} staff`,
  ];
  console.log(`\n  ${lines.join('\n  ')}\n`);

  // VU ids are unique across scenarios, so every VU might ask either pool
  // for its slot; both have to cover the highest id.
  if (vus > sessions.parents.length || vus > sessions.staff.length) {
    exec.test.abort(
      `This run can use ${vus} VUs but the sessions file covers ${Math.min(
        sessions.parents.length,
        sessions.staff.length,
      )}. Rerun: corepack pnpm load:seed --schools ${sessions.schools.length} --sessions ${vus}`,
    );
  }
  if (schools > sessions.schools.length) {
    console.warn(
      `SCHOOLS=${schools} but only ${sessions.schools.length} were seeded: the load of ${schools} ` +
        'schools will land on fewer tenants than it would in life. Seed more with --schools.',
    );
  }
}
