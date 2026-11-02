/**
 * When each background job last ran, and how it went (S4-PLT-24).
 *
 * System health used to call every job "healthy" because it was switched on.
 * A job that threw at three in the morning, or whose timer stopped, looked the
 * same as one that ran a minute ago. Each in-process job now runs through
 * runJob, which keeps its last start, finish, outcome and error here, and the
 * health check reads them: late by three intervals is down, a failed last run
 * is a warning.
 *
 * Per process, like the jobs themselves.
 */
export interface JobRun {
  key: string;
  name: string;
  everyMs: number;
  registeredAt: Date;
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  lastOk: boolean | null;
  lastError: string | null;
  runs: number;
  failures: number;
}

const jobs = new Map<string, JobRun>();

export function registerJob(key: string, name: string, everyMs: number): void {
  const known = jobs.get(key);
  jobs.set(key, {
    ...(known ?? { lastStartedAt: null, lastFinishedAt: null, lastOk: null, lastError: null, runs: 0, failures: 0 }),
    key,
    name,
    everyMs,
    registeredAt: known?.registeredAt ?? new Date(),
  });
}

/**
 * Runs one pass of a job and records it. Never throws: the timers that call
 * this were `void`-ing their promise anyway, and an unhandled rejection from a
 * sweep is a crashed process, not a health signal.
 */
export async function runJob<T>(key: string, pass: () => Promise<T>): Promise<T | undefined> {
  const job = jobs.get(key);
  if (job) job.lastStartedAt = new Date();
  try {
    const result = await pass();
    if (job) Object.assign(job, { lastFinishedAt: new Date(), lastOk: true, lastError: null, runs: job.runs + 1 });
    return result;
  } catch (error) {
    if (job) {
      Object.assign(job, {
        lastFinishedAt: new Date(),
        lastOk: false,
        lastError: (error as Error).message?.slice(0, 300) || String(error),
        runs: job.runs + 1,
        failures: job.failures + 1,
      });
    }
    return undefined;
  }
}

export function jobRuns(): JobRun[] {
  return [...jobs.values()].map((j) => ({ ...j }));
}

export type JobState = 'ok' | 'warn' | 'down';

/** Late by three intervals is down; a failed last run is a warning. */
export function jobState(job: JobRun, now: Date = new Date()): JobState {
  const since = (job.lastFinishedAt ?? job.registeredAt).getTime();
  if (now.getTime() - since > job.everyMs * 3) return 'down';
  if (job.lastOk === false) return 'warn';
  return 'ok';
}

/** For tests: forget every job. */
export function resetJobs(): void {
  jobs.clear();
}
