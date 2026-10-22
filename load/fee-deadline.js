import {
  arrivalScenario,
  BASELINE_PER_SECOND,
  COLD_START,
  JOURNEYS,
  THRESHOLDS,
  totalVUs,
} from './lib/model.js';
import { loadSessions, preflight, schoolsFor, sessionSlot, stagesFor } from './lib/config.js';
import { parentAppOpen, paymentStart, Session, staffFinanceView } from './lib/journeys.js';

/**
 * The fee deadline: the last evening before the second instalment is due,
 * when the families who have not paid yet do, and every one of them opens
 * the app first.
 *
 * Every journey ramps to 50x its normal rate over ten minutes and holds for
 * half an hour:
 *
 *   parents        app opens. There is no parent route to read fees yet, so
 *                  this is refresh and the child switcher - see the README
 *   fee_desk       payment initiation at the rate families will pay, driven
 *                  by accounts sessions because parents cannot open a
 *                  payment today. PAYMENTS= decides what the order call meets
 *   staff_console  accounts and leadership watching collection come in
 */

const sessions = loadSessions(() => open(__ENV.SESSIONS || './.sessions/sessions.json'));
const schools = schoolsFor(sessions);
const spike = stagesFor('feeDeadline');

export const options = {
  scenarios: {
    parents: arrivalScenario('parents', JOURNEYS.parentAppOpen, BASELINE_PER_SECOND.parentAppOpen, spike, {
      schools,
    }),
    fee_desk: arrivalScenario('feeDesk', JOURNEYS.paymentStart, BASELINE_PER_SECOND.paymentStart, spike, {
      schools,
    }),
    staff_console: arrivalScenario(
      'staffConsole',
      JOURNEYS.staffFinanceView,
      BASELINE_PER_SECOND.staffFinanceView,
      spike,
      { schools },
    ),
  },
  thresholds: THRESHOLDS,
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const vus = totalVUs(options.scenarios);

export function setup() {
  preflight(vus, sessions, schools);
}

let parent;
let staff;
const parentSession = () => (parent ??= new Session(sessionSlot(sessions.parents, 'parent')));
const staffSession = () => (staff ??= new Session(sessionSlot(sessions.staff, 'staff')));

export function parents() {
  parentAppOpen(parentSession(), { cold: COLD_START.feeDeadline });
}

export function feeDesk() {
  const session = staffSession();
  paymentStart(session, sessions.schools[session.school].invoices, { cold: COLD_START.feeDeadline });
}

export function staffConsole() {
  staffFinanceView(staffSession(), { cold: COLD_START.feeDeadline });
}
