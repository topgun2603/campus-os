/**
 * Demo fixture (CAREERS_DEMO=1): the candidate a demo sign-in becomes, and
 * the applications she has already made - one at every interesting stage, so
 * the status timeline has something to show. S4-API-49 deletes this folder.
 */
import type { Application, ApplicationStatus, ApplicationStep, Candidate, Job, JobSummary } from '../careers-api.ts';

export const DEMO_CANDIDATE_ID = '00000000-0000-4000-a000-000000000001';

export function demoCandidate(now: number): Candidate {
  return {
    id: DEMO_CANDIDATE_ID,
    fullName: 'Ananya Krishnan',
    email: 'ananya.krishnan@example.in',
    phone: '+91 98450 12345',
    headline: 'PGT Physics · 7 years with CBSE board classes',
    city: 'Bengaluru',
    experienceYears: 7,
    subjects: ['Physics', 'Mathematics'],
    boards: ['cbse', 'icse'],
    qualifications: ['M.Sc. Physics, Bangalore University', 'B.Ed., Regional Institute of Education, Mysuru', 'CTET Paper II, 2019'],
    about:
      'I teach Physics to Classes 11 and 12 and run the school’s astronomy club. My board batches have averaged 84% for five years, and I build every unit around one experiment the children do with their own hands.',
    expectedMonthly: 65000,
    noticeDays: 60,
    resume: { fileName: 'Ananya-Krishnan-Resume-2026.pdf', sizeBytes: 248_000, uploadedAt: new Date(now - 12 * 86_400_000).toISOString() },
  };
}

const summary = (j: Job): JobSummary => {
  const { summary: _s, about: _a, responsibilities: _r, requirements: _q, benefits: _b, hours: _h, startDate: _d, questions: _x, ...rest } = j;
  return rest;
};

const DAY = 86_400_000;

function steps(submittedAt: number, path: [ApplicationStatus, number, string | null][]): ApplicationStep[] {
  return path.map(([status, days, note]) => ({ status, at: new Date(submittedAt + days * DAY).toISOString(), note }));
}

/** Four applications at four stages, against the fixture's own jobs. */
export function demoApplications(jobs: Job[], now: number): Application[] {
  const find = (slugStart: string): Job | undefined => jobs.find((j) => j.slug.startsWith(slugStart));
  const out: Application[] = [];
  const add = (slugStart: string, daysAgo: number, path: [ApplicationStatus, number, string | null][], interviewInDays: number | null, coverNote: string) => {
    const job = find(slugStart);
    if (!job) return;
    const submitted = now - daysAgo * DAY;
    const timeline = steps(submitted, path);
    out.push({
      id: `00000000-0000-4000-b000-${String(out.length + 1).padStart(12, '0')}`,
      job: summary(job),
      status: timeline[timeline.length - 1]!.status,
      submittedAt: new Date(submitted).toISOString(),
      timeline,
      // 10:30 am in India (05:00 UTC), [interviewInDays] from today.
      interviewAt: interviewInDays === null ? null : new Date(Math.floor(now / DAY) * DAY + interviewInDays * DAY + 5 * 3_600_000).toISOString(),
      coverNote,
    });
  };
  add(
    'isc-computer-science-teacher-bengaluru',
    9,
    [
      ['submitted', 0, null],
      ['viewed', 1, null],
      ['shortlisted', 3, 'The academic coordinator would like to see a demo class.'],
      ['interview', 5, 'Demo class and panel interview at the Sarjapur campus.'],
    ],
    3,
    'I have taught Python and Java to ISC batches for four years and would love to build the robotics strand with you.',
  );
  add(
    'pgt-mathematics-hyderabad',
    4,
    [
      ['submitted', 0, null],
      ['viewed', 2, null],
    ],
    null,
    'Mathematics is my second subject and I have taught JEE Main batches on Saturdays for three years.',
  );
  add(
    'pgt-physics-lucknow',
    1,
    [['submitted', 0, null]],
    null,
    'Lucknow is home, and I am looking to move back with my family next term.',
  );
  add(
    'isc-biology-teacher-pune',
    26,
    [
      ['submitted', 0, null],
      ['viewed', 2, null],
      ['not_selected', 9, 'The school chose a candidate with ISC Biology board experience. They have kept your profile for future openings.'],
    ],
    null,
    'Biology is not my main subject, but I hold a minor in it and have taught Class 11 for a year.',
  );
  return out;
}
