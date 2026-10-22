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
 * A normal school day: the 1x that the two spikes are fifty times.
 *
 * Run it first. Its latencies are the reference the spikes are read
 * against, and a target that fails its thresholds here will not tell you
 * anything at 50x.
 */

const sessions = loadSessions(() => open(__ENV.SESSIONS || './.sessions/sessions.json'));
const schools = schoolsFor(sessions);
const day = stagesFor('baseline');

export const options = {
  scenarios: {
    parents: arrivalScenario('parents', JOURNEYS.parentAppOpen, BASELINE_PER_SECOND.parentAppOpen, day, {
      schools,
    }),
    fee_desk: arrivalScenario('feeDesk', JOURNEYS.paymentStart, BASELINE_PER_SECOND.paymentStart, day, {
      schools,
    }),
    staff_console: arrivalScenario(
      'staffConsole',
      JOURNEYS.staffFinanceView,
      BASELINE_PER_SECOND.staffFinanceView,
      day,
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
  parentAppOpen(parentSession(), { cold: COLD_START.normal });
}

export function feeDesk() {
  const session = staffSession();
  paymentStart(session, sessions.schools[session.school].invoices, { cold: COLD_START.normal });
}

export function staffConsole() {
  staffFinanceView(staffSession(), { cold: COLD_START.normal });
}
