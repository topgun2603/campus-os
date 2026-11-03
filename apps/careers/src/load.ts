/**
 * What each public page fetches. Separate from the route files so the tests
 * run the same loading with a fake fetch - including one that is down - and
 * with the fixture.
 */
import type { ApiOptions, CareersStats, Job, JobPage, JobQuery, JobSummary, Loaded, School, SchoolRef } from './careers-api.ts';
import { EMPTY_QUERY, getJob, getSchool, getStats, listJobs, listSchools, parseJobQuery } from './careers-api.ts';

export interface HomeData {
  stats: Loaded<CareersStats>;
  /** The newest twelve: the live stream and the "fresh this week" grid. */
  latest: Loaded<JobPage>;
  schools: Loaded<{ items: (SchoolRef & { openJobs: number })[] }>;
  now: number;
}

export async function loadHome(opts: ApiOptions = {}): Promise<HomeData> {
  const now = opts.now ?? Date.now();
  const o = { ...opts, now };
  const [stats, latest, schools] = await Promise.all([getStats(o), listJobs({ ...EMPTY_QUERY, sort: 'newest' }, o, 12), listSchools(o)]);
  return { stats, latest, schools, now };
}

export interface BoardData {
  query: JobQuery;
  results: Loaded<JobPage>;
  now: number;
}

export async function loadBoard(params: Record<string, string | string[] | undefined>, opts: ApiOptions = {}): Promise<BoardData> {
  const now = opts.now ?? Date.now();
  const query = parseJobQuery(params);
  return { query, results: await listJobs(query, { ...opts, now }), now };
}

export interface JobData {
  job: Loaded<Job>;
  /** Other openings at the same school. */
  more: JobSummary[];
  now: number;
}

export async function loadJob(slug: string, opts: ApiOptions = {}): Promise<JobData> {
  const now = opts.now ?? Date.now();
  const job = await getJob(slug, { ...opts, now });
  if (job.kind !== 'ok') return { job, more: [], now };
  const school = await getSchool(job.data.school.slug, { ...opts, now });
  return { job, more: school.kind === 'ok' ? school.data.jobs.filter((j) => j.id !== job.data.id).slice(0, 3) : [], now };
}

export interface SchoolData {
  school: Loaded<School>;
  now: number;
}

export async function loadSchool(slug: string, opts: ApiOptions = {}): Promise<SchoolData> {
  const now = opts.now ?? Date.now();
  return { school: await getSchool(slug, { ...opts, now }), now };
}
