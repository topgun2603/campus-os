import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * System health that tells the truth (S4-PLT-24): a job is judged by when it
 * last ran, the API by what its requests did, stuck work by its counts, and
 * history is rebuilt from the changes the sampler recorded.
 */
const { registerJob, runJob, jobRuns, jobState, resetJobs } = await import('../dist/common/job-runs.js');
const { recordRequest, vitals, resetVitals } = await import('../dist/common/request-vitals.js');
const { jobsCheck, workCheck, apiCheck, buildHistory, worst } = await import('../dist/platform/health.js');

test('a job: a failed run is recorded and said, not thrown; late by three intervals is down', async () => {
  resetJobs();
  registerJob('sweep', 'Sweep', 1_000);
  assert.equal(await runJob('sweep', async () => 7), 7);
  assert.equal(await runJob('sweep', async () => { throw new Error('relation "x" does not exist'); }), undefined);
  const [job] = jobRuns();
  assert.equal(job.runs, 2);
  assert.equal(job.failures, 1);
  assert.equal(job.lastOk, false);
  assert.match(job.lastError, /does not exist/);
  assert.equal(jobState(job, new Date(job.lastFinishedAt.getTime() + 500)), 'warn');
  assert.equal(jobState(job, new Date(job.lastFinishedAt.getTime() + 3_500)), 'down', 'a stopped timer is down');
  await runJob('sweep', async () => undefined);
  assert.equal(jobState(jobRuns()[0], new Date()), 'ok');
  resetJobs();
});

test('the jobs check names the late one and the failing one', () => {
  const now = new Date('2026-11-02T10:00:00Z');
  const check = jobsCheck(
    [
      { key: 'a', name: 'Notifications', state: 'down', everyMs: 15_000, lastRunAt: '2026-11-02T09:08:00Z', lastOk: true, lastError: null, runs: 9, failures: 0 },
      { key: 'b', name: 'Chat releases', state: 'warn', everyMs: 30_000, lastRunAt: '2026-11-02T09:59:50Z', lastOk: false, lastError: 'timeout', runs: 9, failures: 1 },
      { key: 'c', name: 'Answer sheets', state: 'ok', everyMs: 3_600_000, lastRunAt: null, lastOk: null, lastError: null, runs: 0, failures: 0 },
    ],
    now,
  );
  assert.equal(check.state, 'down');
  assert.match(check.detail, /Notifications is late: last ran 52 min ago/);
  assert.match(check.detail, /Chat releases failed its last run: timeout/);
  assert.equal(jobsCheck([]).state, 'unknown');
});

test('vitals: requests, 5xx share and percentiles over the window; older minutes fall out', () => {
  resetVitals();
  const t0 = Date.parse('2026-11-02T10:00:30Z');
  for (let i = 1; i <= 100; i += 1) recordRequest(i <= 10 ? 503 : 200, i, t0);
  const v = vitals(t0);
  assert.equal(v.requests, 100);
  assert.equal(v.errors, 10);
  assert.equal(v.errorRate, 0.1);
  assert.equal(v.p50Ms, 51);
  assert.equal(v.p95Ms, 96);
  assert.equal(v.perMinute.length, 15);
  assert.equal(vitals(t0 + 16 * 60_000).requests, 0, 'gone after fifteen minutes');
  resetVitals();
});

test('the API check: warn over 5% failing, down over 25%, and quiet traffic decides nothing', () => {
  const v = (requests, errors) => ({ windowMinutes: 15, requests, errors, errorRate: requests ? errors / requests : 0, p50Ms: 10, p95Ms: 20, perMinute: [] });
  assert.equal(apiCheck(v(100, 1), 200, 60).state, 'ok');
  assert.equal(apiCheck(v(100, 6), 200, 60).state, 'warn');
  assert.equal(apiCheck(v(100, 30), 200, 60).state, 'down');
  assert.equal(apiCheck(v(10, 9), 200, 60).state, 'ok', 'ten requests are not a signal');
  assert.equal(apiCheck(v(0, 0), 2048, 60).state, 'warn', 'memory alone');
  assert.match(apiCheck(v(100, 6), 200, 3_700).detail, /Up 1h 1m.*100 requests in 15 min, 6.0% failed, p95 20 ms/);
});

test('stuck work is a warning with counts and schools, never down', () => {
  const q = (key, name, stuck, failed, schools = []) => ({ key, name, rule: '', stuck, failed, schools });
  assert.equal(workCheck([q('sms', 'Text messages', 0, 0)]).state, 'ok');
  const c = workCheck([
    q('notifications', 'Notifications', 12, 0, [{ id: 'a', name: 'A', stuck: 10, failed: 0 }, { id: 'b', name: 'B', stuck: 2, failed: 0 }]),
    q('payments', 'Payments', 0, 3, [{ id: 'a', name: 'A', stuck: 0, failed: 3 }]),
  ]);
  assert.equal(c.state, 'warn');
  assert.equal(c.detail, '12 notifications stuck at 2 school(s); 3 payments failed today.');
  assert.equal(worst(['ok', 'warn', 'down']), 'down');
});

test('history: the state before the range carries in, each change is a segment, uptime counts down time', () => {
  const at = (h) => new Date(Date.UTC(2026, 9, 1, h));
  const events = [
    { check_key: 'database', state: 'ok', detail: 'fine', at: at(0) },
    { check_key: 'database', state: 'down', detail: 'gone', at: at(12) },
    { check_key: 'database', state: 'ok', detail: 'back', at: at(18) },
  ];
  const [db] = buildHistory(events, at(6), at(30));
  assert.equal(db.key, 'database');
  assert.deepEqual(db.segments.map((s) => s.state), ['ok', 'down', 'ok']);
  assert.equal(db.segments[0].from, at(6).toISOString(), 'clipped to the range');
  assert.equal(db.outages, 1);
  assert.equal(db.uptimePct, 75, '6 hours down out of 24');
  const ai = buildHistory(events, at(6), at(30)).find((c) => c.key === 'ai');
  assert.equal(ai.uptimePct, null, 'nothing recorded is not 100%');
});
