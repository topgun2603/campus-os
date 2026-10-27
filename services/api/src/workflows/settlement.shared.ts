/**
 * The settlement cycle, in the words the workflow and the activities
 * both use.
 *
 * Separate from the payroll workflow's vocabulary on purpose: they
 * share a worker and nothing else, and a single `workflows.shared.ts`
 * would be the file every future workflow edits at once.
 */

export const SETTLEMENT_TASK_QUEUE = 'ai-school-settlement';

export interface SettlementCycleInput {
  tenantId: string;
  /** How many days back to ask the aggregator about, per pass. */
  days?: number | undefined;
}

export interface CyclePass {
  /** Payouts recorded for the first time. */
  recorded: number;
  /** Payments matched into a payout and moved from held to settled. */
  matched: number;
  /** Payouts whose total does not agree with what we collected. */
  needsAttention: string[];
  /**
   * Payments whose money is in the wrong place (S2-PAY-07): transferred to
   * an account their order did not name, a transfer that failed, or a
   * refund that left the transfer standing. Optional, because a pass
   * recorded before these were reported has none of them.
   */
  misdirected?: string[] | undefined;
  transferFailed?: string[] | undefined;
  refundLeftTransfer?: string[] | undefined;
}

/** Payments whose transfer is in trouble, by the kind of trouble. */
export interface TransferTrouble {
  misdirected: string[];
  transferFailed: string[];
  refundLeftTransfer: string[];
}

export interface SettlementCycleResult {
  passes: number;
  recorded: number;
  matched: number;
  /** Payouts still disagreeing when the cycle ended. */
  unreconciled: string[];
  outcome: string;
}

export interface SettlementActivities {
  importSettlements(input: SettlementCycleInput): Promise<CyclePass>;
  reportUnreconciled(tenantId: string, settlementIds: string[]): Promise<void>;
  reportTransferTrouble(tenantId: string, trouble: TransferTrouble): Promise<void>;
}

/**
 * How often the cycle looks.
 *
 * Daily, because that is how often an aggregator settles. Hourly would
 * be a hundred times the workflow history for the same answer, and
 * weekly would mean a school waits a week to learn that money they were
 * owed did not arrive.
 */
export const CYCLE_INTERVAL = '1 day';

/**
 * How far back each pass asks.
 *
 * A week, so that every pass overlaps the six before it. That overlap
 * is what does the reconciling: a payout is published before the report
 * naming which payments were in it, so a payment can be known to have
 * settled a day before anything says which batch carried it. Asking
 * again tomorrow is how those find each other, and it is why one pass
 * is a single import rather than an import and a separate matching
 * step - the matching is next week's business as much as today's.
 */
export const DEFAULT_WINDOW_DAYS = 7;

/**
 * How long one execution runs before it starts over.
 *
 * A cron-like workflow that loops forever accumulates history until
 * the event limit stops it dead. Thirty passes and then
 * `continueAsNew`, which is Temporal's own answer: the same workflow
 * carries on with a fresh history and the same id.
 */
export const PASSES_BEFORE_RESTART = 30;
