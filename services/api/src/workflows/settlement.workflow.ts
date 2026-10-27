import { continueAsNew, patched, proxyActivities, sleep } from '@temporalio/workflow';
import { CYCLE_INTERVAL, PASSES_BEFORE_RESTART } from './settlement.shared';
import type {
  SettlementActivities,
  SettlementCycleInput,
  SettlementCycleResult,
} from './settlement.shared';

/**
 * The settlement cycle: ask the aggregator what it paid out, every day,
 * for as long as the school exists.
 *
 * This is the other shape Temporal is for, and it is not the payroll
 * one. Payroll waits for a person; this one never finishes at all. A
 * cron job could call the import endpoint daily - the difference is
 * what happens when it does not. A cron that misses a day leaves no
 * trace, and the school finds out when a bursar notices a fortnight of
 * payments still marked held. Here the missed pass is an event in a
 * history somebody can read, the retry is the engine's job, and the
 * state of the cycle is a question with an answer.
 *
 * It ends only when it is terminated, so it restarts itself: thirty
 * passes and then `continueAsNew`, because a workflow that loops
 * forever accumulates history until the event limit stops it dead.
 * That is Temporal's own answer and not a workaround.
 */

const acts = proxyActivities<SettlementActivities>({
  startToCloseTimeout: '10 minutes',
  retry: {
    /*
     * Six attempts over an hour or so. This activity calls somebody
     * else's API, which is down sometimes, and the next pass is a day
     * away - so it is worth trying for a while rather than waiting
     * until tomorrow.
     */
    maximumAttempts: 6,
    initialInterval: '30 seconds',
    backoffCoefficient: 3,
  },
});

export async function settlementCycle(
  input: SettlementCycleInput,
): Promise<SettlementCycleResult> {
  let recorded = 0;
  let matched = 0;
  let unreconciled: string[] = [];

  for (let pass = 0; pass < PASSES_BEFORE_RESTART; pass += 1) {
    /*
     * One import per pass, over a window that overlaps the last six.
     *
     * That overlap is the reconciling. A payout is published before
     * the report naming which payments were in it, so asking again
     * tomorrow is how a payment finds its batch - which is why this is
     * a cycle rather than one call, and why a pass needs no separate
     * matching step.
     */
    const imported = await acts.importSettlements(input);
    recorded += imported.recorded;
    matched += imported.matched;

    /*
     * A disagreement is reported once per pass, and never resolved.
     *
     * The workflow has no authority to decide which of two records is
     * right, and adjusting one to match the other is how a ledger
     * stops being evidence. What it can do is make sure the same
     * disagreement is in front of a person every day until somebody
     * deals with it.
     */
    if (imported.needsAttention.length > 0) {
      await acts.reportUnreconciled(input.tenantId, imported.needsAttention);
    }
    unreconciled = imported.needsAttention;

    /*
     * Money in the wrong place, the same way (S2-PAY-07): a payment sent
     * to an account its order did not name, a transfer that failed, a
     * refund that left the school holding the fee. Each is in front of a
     * person every day until the aggregator's own record says otherwise.
     *
     * Behind a patch marker, so a cycle already running when this shipped
     * replays its history without meeting an activity it never scheduled.
     */
    if (patched('transfer-trouble-reported')) {
      const trouble = {
        misdirected: imported.misdirected ?? [],
        transferFailed: imported.transferFailed ?? [],
        refundLeftTransfer: imported.refundLeftTransfer ?? [],
      };
      if (
        trouble.misdirected.length + trouble.transferFailed.length + trouble.refundLeftTransfer.length >
        0
      ) {
        await acts.reportTransferTrouble(input.tenantId, trouble);
      }
    }

    await sleep(CYCLE_INTERVAL);
  }

  /*
   * Start again with a clean history, same workflow id.
   *
   * The totals above are deliberately not carried across: they are
   * what this execution did, and a running total over months is a
   * number nobody asked for. The settlements themselves are rows in a
   * table that has them all.
   */
  await continueAsNew<typeof settlementCycle>(input);

  // Unreachable: continueAsNew throws to end this execution. Written
  // out anyway so the signature is honest to anybody reading the type,
  // and so a future edit that stops restarting returns something true.
  return { passes: PASSES_BEFORE_RESTART, recorded, matched, unreconciled, outcome: 'restarted' };
}
