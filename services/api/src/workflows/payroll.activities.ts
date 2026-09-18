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

interface Draftable {
  staff_id: string;
  component_id: string;
  amount_paise: string;
}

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
       * Everyone on the roll, and what they stand to be paid.
       *
       * The salary taken is the one standing on the FIRST of the month. A
       * raise dated the 15th therefore lands in the following month's run,
       * which is wrong for a school that prorates and right for one that does
       * not - and this item has no proration rule to follow. It is written
       * down here rather than guessed at silently; when somebody decides,
       * this query is the one line that changes.
       *
       * Staff who left before the month began are excluded. Staff who left
       * during it are not: they worked part of the month and are owed it.
       */
      const lines = await db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<Draftable>(
          `SELECT ss.staff_id, ss.component_id, ss.amount_paise
             FROM staff_salary ss
             JOIN staff s ON s.id = ss.staff_id
            WHERE s.branch_id = $1
              AND s.status <> 'left'
              AND (s.left_on IS NULL OR s.left_on >= date_trunc('month', $2::date)::date)
              AND ss.during @> date_trunc('month', $2::date)::date
            ORDER BY ss.staff_id`,
          [branchId, period],
        );
        return rows;
      });

      const byStaff = new Map<string, { componentId: string; amountPaise: number }[]>();
      for (const line of lines) {
        const list = byStaff.get(line.staff_id) ?? [];
        list.push({ componentId: line.component_id, amountPaise: Number(line.amount_paise) });
        byStaff.set(line.staff_id, list);
      }

      /*
       * Who is on the roll but has no standing salary.
       *
       * Reported rather than drafted at zero. A payslip for nothing looks
       * like a decision somebody made; an empty list beside the run is a
       * question somebody has to answer before approving it.
       */
      const roll = await db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `SELECT s.id
             FROM staff s
            WHERE s.branch_id = $1
              AND s.status <> 'left'
              AND (s.left_on IS NULL OR s.left_on >= date_trunc('month', $2::date)::date)`,
          [branchId, period],
        );
        return rows.map((r) => r.id);
      });

      /*
       * Anyone already on the run is left alone.
       *
       * This whole activity is retried on failure, and it is not
       * atomic: a database that goes away halfway through leaves some
       * payslips written. The retry has to add the people who are
       * missing and not double the people who are not - and a doubled
       * payslip is somebody paid twice, which nobody finds until the
       * bank statement.
       */
      const already = await payslipsOnRun(db, tenantId, runId);

      for (const [staffId, componentLines] of byStaff) {
        if (already.has(staffId)) continue;
        await asWorkflow(tenantId, () =>
          staff.addPayslip(tenantId, runId, { staffId, lines: componentLines }),
        );
      }

      const skipped = roll.filter((id) => !byStaff.has(id));
      logger.log(`Drafted ${byStaff.size} payslips for ${period}, skipped ${skipped.length}`);
      return { runId, drafted: byStaff.size, skipped };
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

/** Who is on the run already, so a retry adds nobody twice. */
async function payslipsOnRun(
  db: DatabaseService,
  tenantId: string,
  runId: string,
): Promise<Set<string>> {
  return db.withTenant(tenantId, async (client) => {
    const { rows } = await client.query<{ staff_id: string }>(
      'SELECT staff_id FROM payslip WHERE run_id = $1',
      [runId],
    );
    return new Set(rows.map((r) => r.staff_id));
  });
}
