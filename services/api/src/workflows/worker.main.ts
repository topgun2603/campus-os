import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NativeConnection, Worker } from '@temporalio/worker';
import { AppModule } from '../app.module';
import { DatabaseService } from '../database/database.service';
import { StaffService } from '../staff/staff.service';
import { payrollActivities } from './payroll.activities';
import { PAYROLL_TASK_QUEUE } from './payroll.shared';
import { temporalConfig } from './temporal.config';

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
 */
async function main(): Promise<void> {
  const logger = new Logger('Worker');
  const config = temporalConfig();

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  app.enableShutdownHooks();

  const connection = await NativeConnection.connect({ address: config.address });

  const worker = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: PAYROLL_TASK_QUEUE,
    /*
     * The compiled workflow file, not the source.
     *
     * Workflow code is bundled and run in an isolate, so this path is
     * resolved against `dist` at runtime. It is also why the workflow
     * imports an interface for its activities rather than the activities
     * module: nothing in that bundle may reach Nest or a socket.
     */
    workflowsPath: join(__dirname, 'payroll.workflow.js'),
    activities: payrollActivities(app.get(DatabaseService), app.get(StaffService)),
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`${signal}: draining the task queue.`);
    worker.shutdown();
    await app.close();
    await connection.close();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.log(`Listening on ${PAYROLL_TASK_QUEUE} at ${config.address}`);
  await worker.run();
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
