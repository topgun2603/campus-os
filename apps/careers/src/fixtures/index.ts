/**
 * The demo fixture's entry (CAREERS_DEMO=1). S4-API-49 deletes this folder
 * and the `isDemo` branches in careers-api.ts; nothing else imports it.
 */
import type { School } from '../careers-api.ts';
import { SCHOOLS } from './schools.ts';

export { fixtureJobs } from './jobs.ts';
export { demoCandidate, demoApplications } from './candidate.ts';

export const fixtureSchools = (): Omit<School, 'jobs'>[] => SCHOOLS;
