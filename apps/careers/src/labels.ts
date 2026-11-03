/**
 * The words for the API's keys: roles, boards, job types, experience bands
 * and application statuses. English for now; the LMS's three-language
 * switch arrives with S4-API-49's real data.
 */
import type { ApplicationStatus, Board, ExperienceBand, JobType, Role, RoleFamily } from './careers-api.ts';

export const ROLE_LABEL: Record<Role, string> = {
  pgt: 'PGT · Classes 11–12',
  tgt: 'TGT · Classes 6–10',
  prt: 'Primary teacher',
  'pre-primary': 'Pre-primary teacher',
  'special-educator': 'Special educator',
  'sports-coach': 'Sports & PE coach',
  coordinator: 'Coordinator',
  'vice-principal': 'Vice principal',
  counsellor: 'Counsellor',
  librarian: 'Librarian',
  'lab-assistant': 'Lab assistant',
  accountant: 'Accountant',
  'transport-manager': 'Transport manager',
  'front-office': 'Front office & admissions',
};

/** The short form a chip has room for. */
export const ROLE_SHORT: Record<Role, string> = {
  pgt: 'PGT',
  tgt: 'TGT',
  prt: 'Primary',
  'pre-primary': 'Pre-primary',
  'special-educator': 'Special educator',
  'sports-coach': 'Coach',
  coordinator: 'Coordinator',
  'vice-principal': 'Vice principal',
  counsellor: 'Counsellor',
  librarian: 'Librarian',
  'lab-assistant': 'Lab assistant',
  accountant: 'Accountant',
  'transport-manager': 'Transport',
  'front-office': 'Front office',
};

export const FAMILY_LABEL: Record<RoleFamily, string> = {
  teaching: 'Teaching',
  leadership: 'Leadership',
  support: 'Student support',
  operations: 'Operations',
};

export const BOARD_LABEL: Record<Board, string> = { cbse: 'CBSE', icse: 'ICSE', state: 'State board' };

export const TYPE_LABEL: Record<JobType, string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract' };

export const EXPERIENCE_LABEL: Record<ExperienceBand, string> = {
  fresher: 'Fresher',
  '1-3': '1–3 years',
  '3-6': '3–6 years',
  '6-10': '6–10 years',
  '10+': '10+ years',
};

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  submitted: 'Sent',
  viewed: 'Viewed by school',
  shortlisted: 'Shortlisted',
  interview: 'Interview',
  offered: 'Offer made',
  hired: 'Hired',
  not_selected: 'Not selected',
  withdrawn: 'Withdrawn',
};

/** What each status means, in a sentence the candidate reads under the timeline. */
export const STATUS_HINT: Record<ApplicationStatus, string> = {
  submitted: 'Your application is with the school. Most schools reply within a week.',
  viewed: 'The school has opened your application and resume.',
  shortlisted: 'You are on the shortlist. Expect a call or a message about next steps.',
  interview: 'You have an interview. Bring a lesson plan for your demo class.',
  offered: 'The school has made you an offer. Congratulations.',
  hired: 'You have accepted. Welcome to your new staffroom.',
  not_selected: 'The school went with another candidate this time.',
  withdrawn: 'You withdrew this application.',
};

/** The path every application walks; the timeline draws these five in order. */
export const STATUS_PATH: ApplicationStatus[] = ['submitted', 'viewed', 'shortlisted', 'interview', 'offered'];
