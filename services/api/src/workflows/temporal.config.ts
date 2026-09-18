import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Client, Connection } from '@temporalio/client';
import { PAYROLL_TASK_QUEUE } from './payroll.shared';
import type { PayrollRunInput } from './payroll.shared';

export interface TemporalConfig {
  address: string;
  namespace: string;
}

/**
 * Read per call, so a deployment is configured without a rebuild, and
 * defaulted to the local cluster in `compose.yaml`.
 */
export function temporalConfig(env: NodeJS.ProcessEnv = process.env): TemporalConfig {
  return {
    address: env['TEMPORAL_ADDRESS'] ?? '127.0.0.1:7233',
    namespace: env['TEMPORAL_NAMESPACE'] ?? 'default',
  };
}

/**
 * Starting a workflow from the API.
 *
 * The connection is opened on first use rather than at boot, for the
 * same reason `DatabaseService` builds its pool lazily: the OpenAPI
 * emitter boots the whole application to read its routes, and a
 * provider that dialled a workflow engine at construction would make
 * generating the contract require a running cluster.
 *
 * When the cluster is unreachable this throws a 503 rather than
 * swallowing it. A payroll run that was asked for and never started is
 * the failure where salaries are late and nobody knows why - so the
 * person who pressed the button is told immediately.
 */
@Injectable()
export class Workflows {
  private readonly logger = new Logger(Workflows.name);
  private client: Client | undefined;

  private async connect(): Promise<Client> {
    if (this.client) return this.client;
    const config = temporalConfig();
    try {
      const connection = await Connection.connect({ address: config.address });
      this.client = new Client({ connection, namespace: config.namespace });
      return this.client;
    } catch (error) {
      this.logger.error(`Temporal at ${config.address}: ${(error as Error).message}`);
      throw new ServiceUnavailableException(
        'The workflow engine is not reachable, so the run was not started. Nothing has ' +
          'been drafted and nothing has been paid.',
      );
    }
  }

  /**
   * Starts a month's payroll, and refuses to start it twice.
   *
   * The workflow id is the tenant, the campus and the month, which
   * makes "start April's payroll for the main campus" the same request
   * however many times it is sent: Temporal rejects a duplicate id
   * while one is running, and that rejection is the idempotency rather
   * than a check we perform.
   */
  async startPayrollRun(input: PayrollRunInput): Promise<{ workflowId: string; runId: string }> {
    const client = await this.connect();
    const month = input.period.slice(0, 7);
    const workflowId = `payroll:${input.tenantId}:${input.branchId}:${month}`;

    const handle = await client.workflow.start('payrollRun', {
      taskQueue: PAYROLL_TASK_QUEUE,
      workflowId,
      args: [input],
    });

    return { workflowId, runId: handle.firstExecutionRunId };
  }

  /** What a started run is doing now, for the screen that asked for it. */
  async payrollRunStatus(workflowId: string): Promise<{ status: string; result?: unknown }> {
    const client = await this.connect();
    const handle = client.workflow.getHandle(workflowId);
    const description = await handle.describe();

    if (description.status.name !== 'COMPLETED') {
      return { status: description.status.name };
    }
    return { status: description.status.name, result: await handle.result() };
  }
}
