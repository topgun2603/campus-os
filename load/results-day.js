import {
  arrivalScenario,
  BASELINE_PER_SECOND,
  COLD_START,
  JOURNEYS,
  THRESHOLDS,
  totalVUs,
} from './lib/model.js';
import { loadSessions, preflight, schoolsFor, sessionSlot, stagesFor } from './lib/config.js';
import { parentAppOpen, parentResults, Session, staffFinanceView } from './lib/journeys.js';

/**
 * Results day: an HOD publishes the half-yearly results at ten in the
 * morning, a push reaches every family, and within two minutes the school's
 * whole parent body is opening the app to read them.
 *
 * Three scenarios, together 50x a normal day at the peak:
 *
 *   parents_normal   the ordinary 1x of app opens, which does not stop
 *   parents_results  results checks, ramping to 49x the normal open rate
 *   staff_console    accounts and leadership at their normal rate
 *
 * See load/README.md for the numbers and their sources.
 */

const sessions = loadSessions(() => open(__ENV.SESSIONS || './.sessions/sessions.json'));
const schools = schoolsFor(sessions);
const spike = stagesFor('resultsDay');
const flat = spike.map((s) => ({ seconds: s.seconds, from: 1, to: 1 }));

export const options = {
  scenarios: {
    parents_normal: arrivalScenario('parentsNormal', JOURNEYS.parentAppOpen, BASELINE_PER_SECOND.parentAppOpen, flat, {
      schools,
    }),
    parents_results: arrivalScenario(
      'parentsResults',
      JOURNEYS.parentResults,
      BASELINE_PER_SECOND.parentAppOpen,
      spike,
      { schools, minus: 1 },
    ),
    staff_console: arrivalScenario(
      'staffConsole',
      JOURNEYS.staffFinanceView,
      BASELINE_PER_SECOND.staffFinanceView,
      flat,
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

export function parentsNormal() {
  parentAppOpen(parentSession(), { cold: COLD_START.normal });
}

export function parentsResults() {
  parentResults(parentSession(), { cold: COLD_START.resultsDay });
}

export function staffConsole() {
  staffFinanceView(staffSession(), { cold: COLD_START.normal });
}
