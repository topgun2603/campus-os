import { proxyActivities, sleep } from '@temporalio/workflow';
import { APPROVAL_DEADLINE, APPROVAL_POLL } from './payroll.shared';
import type { PayrollActivities, PayrollRunInput, PayrollRunResult } from './payroll.shared';

/**
 * The monthly payroll run.
 *
 * Draft every payslip, wait - possibly for days - for a human to approve it,
 * then mark it paid. That middle step is the whole reason this is a workflow
 * and not a cron job: nothing else in the stack can hold a piece of work open
 * across a deploy, a restart and a fortnight of nobody looking at it.
 *
 * Nothing here talks to the database. This function runs in a deterministic
 * sandbox and is replayed from history after any crash, so a `SELECT` in here
 * would run again on every replay. Every side effect is an activity, and the
 * only clock it may read is Temporal's.
 *
 * The human half deliberately stays where it already is: approving a run is
 * the existing payroll endpoint writing the existing row. The workflow polls
 * for that rather than receiving a signal, so that approving payroll keeps
 * working on a day when the workflow engine does not.
 */

const acts = proxyActivities<PayrollActivities>({
  // Long enough for a branch with a few hundred staff, short enough that a
  // wedged activity is noticed on the same day.
  startToCloseTimeout: '5 minutes',
  retry: {
    // Four attempts, widening. Drafting is the only activity that writes much,
    // and it is the one most likely to meet a database that is briefly gone.
    maximumAttempts: 4,
    initialInterval: '10 seconds',
  },
});

/** Statuses that end the wait. Anything else means nobody has decided yet. */
const DECIDED = new Set(['approved', 'paid', 'cancelled']);

export async function payrollRun(input: PayrollRunInput): Promise<PayrollRunResult> {
  const drafted = await acts.draftRun(input);

  /*
   * Wait for a decision, checking on a timer.
   *
   * `condition` with a deadline would be the shape here if approval arrived
   * as a signal. It does not - it arrives as a row somebody else updated - so
   * the loop sleeps and asks. The deadline is enforced by counting the polls
   * rather than by racing a timer against them, because a race that loses by
   * a second leaves the run in neither state.
   */
  const polls = Math.ceil((days(APPROVAL_DEADLINE) * 24) / hours(APPROVAL_POLL));
  let status = 'draft';

  for (let i = 0; i < polls; i += 1) {
    await sleep(APPROVAL_POLL);
    status = await acts.runStatus(input.tenantId, drafted.runId);
    if (DECIDED.has(status)) break;
  }

  if (status === 'approved') {
    await acts.markPaid(input.tenantId, drafted.runId);
    return { ...drafted, outcome: 'paid' };
  }

  if (status === 'paid') {
    // Somebody took it all the way by hand while the workflow was asleep.
    // Nothing to do, and marking it paid a second time would be a lie in the
    // audit trail about who paid it.
    return { ...drafted, outcome: 'paid' };
  }

  if (status === 'cancelled') return { ...drafted, outcome: 'cancelled' };

  await acts.recordAbandoned(input.tenantId, drafted.runId);
  return { ...drafted, outcome: 'abandoned' };
}

/*
 * The two helpers below exist so that the deadline and the poll interval stay
 * readable strings in payroll.shared.ts, which the console and the tests also
 * read. Parsing them here keeps one definition of "thirty days" rather than a
 * string for people and a number for code that drift apart.
 */
function days(span: string): number {
  const match = /^(\d+)\s*days?$/.exec(span);
  if (!match?.[1]) throw new Error(`Not a span in days: ${span}`);
  return Number(match[1]);
}

function hours(span: string): number {
  const match = /^(\d+)\s*hours?$/.exec(span);
  if (!match?.[1]) throw new Error(`Not a span in hours: ${span}`);
  return Number(match[1]);
}
