import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NativeConnection, Worker } from '@temporalio/worker';
import { AppModule } from '../app.module';
import { DatabaseService } from '../database/database.service';
import { StaffService } from '../staff/staff.service';
import { CreatorPayoutsService } from '../payments/creator-payouts.service';
import { SettlementsService } from '../payments/settlements.service';
import { payrollActivities } from './payroll.activities';
import { PAYROLL_TASK_QUEUE } from './payroll.shared';
import { settlementActivities } from './settlement.activities';
import { SETTLEMENT_TASK_QUEUE } from './settlement.shared';
import { temporalConfig } from './temporal.config';
import { PupilReadingsService } from '../pupil-readings/pupil-readings.service';
import { pupilReadingsActivities } from './pupil-readings.activities';
import { ensurePupilReadingsSchedule } from './pupil-readings.schedule';
import { PUPIL_READINGS_TASK_QUEUE } from './pupil-readings.shared';

/**
 * The worker: a second process beside the API, from the same image.
 *
 * A separate process rather than a thread inside the API, because the
 * two have opposite lifetimes. The API answers in milliseconds and is
 * restarted whenever anybody deploys; a payroll run lives for a month.
 * Running the worker inside the API would tie the second to the first,
 * and every deploy would interrupt exactly the work that is meant to
 * survive one.
 *
 * It borrows the API's dependency injection rather than rebuilding it.
 * `createApplicationContext` boots every provider and listens on no
 * port, so the activities are the real `StaffService` and the real
 * `DatabaseService` - one pool, one set of credentials, the same row
 * level security and the same audit write a request gets. That is the
 * whole argument of `ADR-0010`.
 *
 * Two queues, two workers, one process. A settlement cycle retrying
 * against an aggregator that is down must not starve a payroll run
 * waiting to be marked paid, and a task queue is how Temporal keeps
 * two kinds of work from sharing a fate.
 */
async function main(): Promise<void> {
  const logger = new Logger('Worker');
  const config = temporalConfig();

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  app.enableShutdownHooks();

  const connection = await NativeConnection.connect({ address: config.address });

  /*
   * The compiled workflow file, not the source.
   *
   * Workflow code is bundled and run in an isolate, so these paths are
   * resolved against `dist` at runtime. It is also why each workflow
   * names its activities through an interface rather than importing
   * the module that implements them: nothing in those bundles may
   * reach Nest or a socket.
   */
  const payroll = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: PAYROLL_TASK_QUEUE,
    workflowsPath: join(__dirname, 'payroll.workflow.js'),
    activities: payrollActivities(app.get(DatabaseService), app.get(StaffService)),
  });

  const settlement = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: SETTLEMENT_TASK_QUEUE,
    workflowsPath: join(__dirname, 'settlement.workflow.js'),
    activities: settlementActivities(
      app.get(DatabaseService),
      app.get(SettlementsService),
      app.get(CreatorPayoutsService),
    ),
  });

  // The night's AI readings of changed pupils (S4-AI-11), and the schedule that starts them.
  const readings = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: PUPIL_READINGS_TASK_QUEUE,
    workflowsPath: join(__dirname, 'pupil-readings.workflow.js'),
    activities: pupilReadingsActivities(app.get(PupilReadingsService)),
  });
  logger.log(`Nightly AI readings schedule: ${await ensurePupilReadingsSchedule(config)}.`);

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`${signal}: draining every task queue.`);
    payroll.shutdown();
    settlement.shutdown();
    readings.shutdown();
    await app.close();
    await connection.close();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.log(
    `Listening on ${PAYROLL_TASK_QUEUE}, ${SETTLEMENT_TASK_QUEUE} and ${PUPIL_READINGS_TASK_QUEUE} at ${config.address}`,
  );
  await Promise.all([payroll.run(), settlement.run(), readings.run()]);
  logger.log('Stopped.');
  await app.close();
}

void main().catch((error: unknown) => {
  // A worker that cannot start must exit loudly. Staying up and
  // processing nothing is the failure where payroll silently does not
  // run and nobody finds out until the salaries are late.
  new Logger('Worker').error(`Did not start: ${(error as Error).message}`);
  process.exitCode = 1;
});
