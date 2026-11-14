import { Client, Connection, ScheduleAlreadyRunning, ScheduleOverlapPolicy } from '@temporalio/client';
import {
  PUPIL_READINGS_CRON,
  PUPIL_READINGS_SCHEDULE_ID,
  PUPIL_READINGS_TASK_QUEUE,
  PUPIL_READINGS_TIME_ZONE,
  PUPIL_READINGS_WORKFLOW,
} from './pupil-readings.shared';
import type { TemporalConfig } from './temporal.config';

/**
 * The nightly AI reading run as a Temporal Schedule (S4-AI-11): 21:00 India
 * time, every day, one night at a time.
 *
 * Made by the worker when it starts, and left alone when it already exists -
 * so deploying a second worker, or restarting one, is not a second schedule.
 * A night still running at the next 21:00 is not overlapped (SKIP): the next
 * night starts with the batches that one left open.
 *
 * A schedule rather than a cron in the API: a missed night is visible in
 * Temporal's history, the run's retries are the engine's, and the state of a
 * night is a question with an answer - the settlement cycle's argument.
 */
export async function ensurePupilReadingsSchedule(config: TemporalConfig): Promise<'created' | 'exists'> {
  const connection = await Connection.connect({ address: config.address });
  try {
    const client = new Client({ connection, namespace: config.namespace });
    try {
      await client.schedule.create({
        scheduleId: PUPIL_READINGS_SCHEDULE_ID,
        spec: { cronExpressions: [PUPIL_READINGS_CRON], timezone: PUPIL_READINGS_TIME_ZONE },
        action: {
          type: 'startWorkflow',
          workflowType: PUPIL_READINGS_WORKFLOW,
          taskQueue: PUPIL_READINGS_TASK_QUEUE,
          args: [],
        },
        policies: { overlap: ScheduleOverlapPolicy.SKIP, catchupWindow: '1 hour' },
      });
      return 'created';
    } catch (error) {
      if (error instanceof ScheduleAlreadyRunning) return 'exists';
      throw error;
    }
  } finally {
    await connection.close();
  }
}
