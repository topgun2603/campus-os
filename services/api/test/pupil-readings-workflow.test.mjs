import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';

/**
 * The night of AI readings (S4-AI-11), as a workflow, on a time-skipping
 * test server: one submit per school, a batch left from an earlier night
 * collected first, every open batch asked after until it ends, and a school
 * that fails not stopping the others. The activities are stand-ins; what
 * they do to the database is pupil-readings-api.test.mjs's.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

test('one night: each school sends once, open batches are collected until they end, a failing school is skipped', async () => {
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  const submitted = [];
  const asked = new Map();
  try {
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: 'readings-test',
      workflowsPath: join(HERE, '..', 'dist', 'workflows', 'pupil-readings.workflow.js'),
      activities: {
        schoolsToRead: async () => ['school-a', 'school-b', 'school-broken', 'school-quiet'],
        openBatches: async (tenantId) => (tenantId === 'school-a' ? ['a-left-from-last-night'] : []),
        submitNight: async (tenantId) => {
          if (tenantId === 'school-broken') throw new Error('the gateway is down for this one');
          submitted.push(tenantId);
          if (tenantId === 'school-quiet') return { tenantId, batchRowId: null, pupils: 0, skipped: 'nothing_new' };
          return { tenantId, batchRowId: `${tenantId}-tonight`, pupils: 3, skipped: null };
        },
        collectBatch: async (_tenantId, batchRowId) => {
          const n = (asked.get(batchRowId) ?? 0) + 1;
          asked.set(batchRowId, n);
          // Tonight's batches take three asks; last night's has already ended.
          return batchRowId.endsWith('-tonight') && n < 3 ? 'in_progress' : 'ended';
        },
      },
    });

    const result = await worker.runUntil(
      env.client.workflow.execute('pupilReadingsNightly', {
        taskQueue: 'readings-test',
        workflowId: `readings-test-${randomUUID()}`,
        args: [],
      }),
    );

    assert.deepEqual(submitted, ['school-a', 'school-b', 'school-quiet']);
    assert.deepEqual(result, { schools: 4, sent: 6, batches: 2, leftOpen: 0 });
    assert.equal(asked.get('a-left-from-last-night'), 1);
    assert.equal(asked.get('school-a-tonight'), 3);
    assert.equal(asked.get('school-b-tonight'), 3);
  } finally {
    await env.teardown();
  }
});

test('the schedule is 21:00 India time, every day, never two nights at once', async () => {
  const shared = await import('../dist/workflows/pupil-readings.shared.js');
  assert.equal(shared.PUPIL_READINGS_CRON, '0 21 * * *');
  assert.equal(shared.PUPIL_READINGS_TIME_ZONE, 'Asia/Kolkata');
  assert.equal(shared.PUPIL_READINGS_WORKFLOW, 'pupilReadingsNightly');
  const { readFileSync } = await import('node:fs');
  const schedule = readFileSync(join(HERE, '..', 'src', 'workflows', 'pupil-readings.schedule.ts'), 'utf8');
  assert.match(schedule, /overlap: ScheduleOverlapPolicy\.SKIP/);
  assert.match(schedule, /ScheduleAlreadyRunning/);
  const worker = readFileSync(join(HERE, '..', 'src', 'workflows', 'worker.main.ts'), 'utf8');
  assert.match(worker, /ensurePupilReadingsSchedule\(config\)/);
});
