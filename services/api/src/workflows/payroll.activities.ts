import { Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { StaffService } from '../staff/staff.service';
import type { DraftedRun, PayrollActivities, PayrollRunInput } from './payroll.shared';

/**
 * What the payroll workflow is allowed to touch.
 *
 * Activities, not workflow code: everything here reaches the database, and
 * none of it is deterministic. The workflow calls these and Temporal records
 * what they returned, so a worker that dies mid-run replays the decisions
 * rather than the side effects - which is the only reason it is safe to open
 * a payroll run inside something that can be retried.
 *
 * Every one of them goes through the services the console already uses rather
 * than issuing its own UPDATE. The run a workflow opens and the run a clerk
 * opens have to be the same row, written the same way, with the same audit
 * event - otherwise "who opened this run" has two answers depending on which
 * code path made it, and the audit trail stops being a trail.
 */

/**
 * The actor recorded on everything the workflow writes.
 *
 * A label rather than a user id, because there is no user: the run was
 * scheduled, not clicked. `audit_event` keeps the label precisely so that a
 * row survives the account that made it, and a row nobody made needs one all
 * the more.
 */
const ACTOR = 'Payroll workflow';

export function payrollActivities(db: DatabaseService, staff: StaffService): PayrollActivities {
  const logger = new Logger('PayrollActivities');

  const asWorkflow = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
    // The services call db.mutate(), which reads the tenant from async storage
    // and refuses to run without one. A worker has no request to carry it, so
    // the activity establishes the context the same way a request would.
    runInTenantContext({ tenantId, actorLabel: ACTOR }, fn);

  return {
    async draftRun(input: PayrollRunInput): Promise<DraftedRun> {
      const { tenantId, branchId, period } = input;

      /*
       * The run, opened or found.
       *
       * A retried activity must not fail on the run it opened itself
       * last time. The database allows one run per campus per month and
       * the service turns the second into a 409, so the conflict is read
       * as "it is already there" rather than as an error.
       */
      let runId: string;
      try {
        runId = (await asWorkflow(tenantId, () => staff.openRun({ branchId, period }))).id;
      } catch (error) {
        const existing = await existingRun(db, tenantId, branchId, period);
        if (!existing) throw error;
        logger.log(`A run for ${period} is already open; continuing with it.`);
        runId = existing;
      }

      /*
       * Everyone on the roll, from what they stand to be paid.
       *
       * StaffService.draftRun is the one implementation (S4-API-96): the
       * console's "Put everyone on the run" and this activity write the
       * same payslips the same way, with the same audit events. It leaves
       * anyone already on the run alone, which is what makes a retry after
       * a half-finished attempt safe - though it is one transaction, so a
       * half-finished attempt now writes nothing at all.
       */
      const result = await asWorkflow(tenantId, () => staff.draftRun(tenantId, runId));
      const skipped = result.skipped.map((s) => s.staffId);
      const drafted = result.added + result.alreadyOn;
      logger.log(`Drafted ${drafted} payslips for ${period}, skipped ${skipped.length}`);
      return { runId, drafted, skipped };
    },

    /**
     * What the run's status is right now.
     *
     * A read, not a wait. The workflow does the waiting, because a database
     * connection held open for thirty days is not a wait, it is a leak.
     */
    async runStatus(tenantId: string, runId: string): Promise<string> {
      const detail = await staff.run(tenantId, runId);
      return detail.status;
    },

    async markPaid(tenantId: string, runId: string): Promise<void> {
      await asWorkflow(tenantId, () =>
        staff.decideRun(tenantId, runId, ACTOR, { status: 'paid' }),
      );
    },

    /**
     * Nobody decided within the deadline.
     *
     * The run is deliberately NOT cancelled. A payroll run that a workflow
     * cancelled because a person was slow is a month of salaries deleted by a
     * timer, and the person who eventually opens it would find no trace of
     * why. So the workflow writes down that it stopped waiting and leaves the
     * run exactly where it was, for a human to approve or cancel late.
     */
    async recordAbandoned(tenantId: string, runId: string): Promise<void> {
      // Nothing is written but the audit event itself, which is the
      // point: the run is left exactly as it was.
      await db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, (_client, audit) => {
        audit({
          action: 'payroll.approval_abandoned',
          entityType: 'payroll_run',
          entityId: runId,
          summary: 'The workflow stopped waiting for an approval. The run is untouched.',
        });
        return Promise.resolve();
      });
    },
  };
}

/** The run this campus and month already has, if any. */
async function existingRun(
  db: DatabaseService,
  tenantId: string,
  branchId: string,
  period: string,
): Promise<string | null> {
  return db.withTenant(tenantId, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM payroll_run
        WHERE branch_id = $1 AND period = date_trunc('month', $2::date)::date`,
      [branchId, period],
    );
    return rows[0]?.id ?? null;
  });
}
