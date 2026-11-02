/**
 * The API's own vital signs over the last fifteen minutes: how many requests,
 * how many failed on our side (5xx), and how long they took (S4-PLT-24).
 *
 * Kept in this process, a bucket a minute. Durations are sampled to at most
 * 2,000 per minute so a busy minute costs fixed memory; percentiles over a
 * sample of that size are well inside what a health page needs.
 */
const WINDOW_MINUTES = 15;
const SAMPLE_PER_MINUTE = 2_000;

interface Bucket {
  minute: number;
  requests: number;
  errors: number;
  durations: number[];
}

const buckets: Bucket[] = [];

const minuteOf = (ms: number) => Math.floor(ms / 60_000);

export function recordRequest(status: number, ms: number, now: number = Date.now()): void {
  const minute = minuteOf(now);
  let bucket = buckets[buckets.length - 1];
  if (!bucket || bucket.minute !== minute) {
    bucket = { minute, requests: 0, errors: 0, durations: [] };
    buckets.push(bucket);
    while (buckets.length > 0 && buckets[0]!.minute <= minute - WINDOW_MINUTES) buckets.shift();
  }
  bucket.requests += 1;
  if (status >= 500) bucket.errors += 1;
  if (bucket.durations.length < SAMPLE_PER_MINUTE) bucket.durations.push(ms);
  else bucket.durations[Math.floor(Math.random() * SAMPLE_PER_MINUTE)] = ms;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!);
}

export interface VitalsMinute {
  at: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
}

export interface Vitals {
  windowMinutes: number;
  requests: number;
  errors: number;
  /** 5xx as a share of requests, 0 to 1. */
  errorRate: number;
  p50Ms: number | null;
  p95Ms: number | null;
  perMinute: VitalsMinute[];
}

export function vitals(now: number = Date.now()): Vitals {
  const last = minuteOf(now);
  const by = new Map(buckets.filter((b) => b.minute > last - WINDOW_MINUTES).map((b) => [b.minute, b]));
  const perMinute: VitalsMinute[] = [];
  const all: number[] = [];
  let requests = 0;
  let errors = 0;
  for (let m = last - WINDOW_MINUTES + 1; m <= last; m += 1) {
    const b = by.get(m);
    const sorted = b ? [...b.durations].sort((x, y) => x - y) : [];
    perMinute.push({ at: new Date(m * 60_000).toISOString(), requests: b?.requests ?? 0, errors: b?.errors ?? 0, p95Ms: percentile(sorted, 95) });
    requests += b?.requests ?? 0;
    errors += b?.errors ?? 0;
    all.push(...sorted);
  }
  all.sort((x, y) => x - y);
  return {
    windowMinutes: WINDOW_MINUTES,
    requests,
    errors,
    errorRate: requests ? errors / requests : 0,
    p50Ms: percentile(all, 50),
    p95Ms: percentile(all, 95),
    perMinute,
  };
}

/** For tests. */
export function resetVitals(): void {
  buckets.length = 0;
}
