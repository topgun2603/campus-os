import { proxyActivities, sleep } from '@temporalio/workflow';
import { POLL_FOR_AT_MOST_MS, POLL_INTERVAL } from './pupil-readings.shared';
import type { PupilReadingsActivities, PupilReadingsNightResult } from './pupil-readings.shared';

/**
 * One night of AI readings (S4-AI-11), started by a Temporal Schedule at
 * 21:00 India time (pupil-readings.schedule.ts).
 *
 * For every school with the Claude add-on on: send the pupils with something
 * new since their last reading - and only them - in one Message Batches
 * request; then ask after each batch every fifteen minutes until it has
 * ended, when the gateway files a draft reading per pupil. A batch left from a
 * night the worker did not finish is collected first.
 *
 * A school that fails does not stop the others: its submit is retried by
 * Temporal, and if it still fails the night goes on without it. Nothing here
 * decides anything: every reading is a draft until a teacher approves it.
 */

const acts = proxyActivities<PupilReadingsActivities>({
  startToCloseTimeout: '10 minutes',
  retry: { maximumAttempts: 4, initialInterval: '1 minute', backoffCoefficient: 3 },
});

export async function pupilReadingsNightly(): Promise<PupilReadingsNightResult> {
  const schools = await acts.schoolsToRead();
  let open: { tenantId: string; batchRowId: string }[] = [];
  let sent = 0;
  let batches = 0;

  for (const tenantId of schools) {
    try {
      for (const batchRowId of await acts.openBatches(tenantId)) open.push({ tenantId, batchRowId });
      const night = await acts.submitNight(tenantId);
      if (night.batchRowId) {
        open.push({ tenantId, batchRowId: night.batchRowId });
        sent += night.pupils;
        batches += 1;
      }
    } catch {
      // Retried and still failing: this school is read tomorrow night. The rest go on.
    }
  }

  const started = Date.now();
  while (open.length > 0 && Date.now() - started < POLL_FOR_AT_MOST_MS) {
    await sleep(POLL_INTERVAL);
    const still: typeof open = [];
    for (const batch of open) {
      try {
        if ((await acts.collectBatch(batch.tenantId, batch.batchRowId)) === 'in_progress') still.push(batch);
      } catch {
        still.push(batch);
      }
    }
    open = still;
  }

  return { schools: schools.length, sent, batches, leftOpen: open.length };
}
