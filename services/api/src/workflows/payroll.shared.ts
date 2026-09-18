/**
 * The words the workflow and the activities both use.
 *
 * Its own file because workflow code runs in a sandbox that must stay
 * deterministic: it may not import the Nest application, the database,
 * or anything that reaches the network. Types are erased at compile
 * time, so both sides can share these without either dragging the other
 * into the isolate.
 */

/** The queue this application's workers listen on. */
export const PAYROLL_TASK_QUEUE = 'ai-school-payroll';

export interface PayrollRunInput {
  tenantId: string;
  branchId: string;
  /** Any date in the month; it is truncated to the first. */
  period: string;
  /** Who asked for it, for the audit trail. */
  requestedBy?: string | undefined;
}

export interface DraftedRun {
  runId: string;
  /** How many payslips were drafted from a standing salary. */
  drafted: number;
  /** Staff with no salary structure at all. Nobody is drafted for them. */
  skipped: string[];
}

export interface PayrollRunResult {
  runId: string;
  drafted: number;
  skipped: string[];
  /** 'paid', 'cancelled', or 'abandoned' when nobody decided in time. */
  outcome: string;
}

/**
 * What the workflow may ask the outside world to do.
 *
 * Declared here rather than beside the implementation, and as an
 * interface rather than `typeof import('./payroll.activities')` which
 * is the usual shape. That file reaches Nest and the database; naming
 * its type from workflow code invites a bundler to follow the import
 * into the sandbox, and a type-only import is one refactor away from
 * becoming a real one. This way the workflow bundle holds no reference
 * to it at all.
 */
export interface PayrollActivities {
  draftRun(input: PayrollRunInput): Promise<DraftedRun>;
  runStatus(tenantId: string, runId: string): Promise<string>;
  markPaid(tenantId: string, runId: string): Promise<void>;
  recordAbandoned(tenantId: string, runId: string): Promise<void>;
}

/**
 * How long the workflow will wait for a human to approve a run.
 *
 * Thirty days rather than forever. A run nobody has approved a month
 * later is not waiting, it is forgotten, and a workflow that waits
 * forever is a workflow that accumulates.
 */
export const APPROVAL_DEADLINE = '30 days';

/**
 * How often it looks to see whether somebody has approved it.
 *
 * Polling rather than a signal, and that is a decision rather than
 * laziness. Approval happens through the payroll endpoint that already
 * exists, which knows nothing about Temporal - and must not learn,
 * because then approving a payroll run would fail whenever a workflow
 * engine is unreachable. Money must not depend on that.
 */
export const APPROVAL_POLL = '1 hour';
