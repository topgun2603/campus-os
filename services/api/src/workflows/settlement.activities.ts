import { Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import type { CreatorPayoutsService } from '../payments/creator-payouts.service';
import { SettlementsService } from '../payments/settlements.service';
import { DEFAULT_WINDOW_DAYS } from './settlement.shared';
import type {
  CyclePass,
  SettlementActivities,
  SettlementCycleInput,
  TransferTrouble,
} from './settlement.shared';

/**
 * What the settlement cycle is allowed to touch.
 *
 * The same bargain as payroll, per `ADR-0010`: the real
 * `SettlementsService` inside `runInTenantContext`, so a payout
 * recorded by the cycle is the same row, written the same way, with the
 * same audit event, as one imported by a bursar pressing a button.
 */

const ACTOR = 'Settlement cycle';

export function settlementActivities(
  db: DatabaseService,
  settlements: SettlementsService,
  payouts?: CreatorPayoutsService,
): SettlementActivities {
  const logger = new Logger('SettlementActivities');

  const asWorkflow = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
    runInTenantContext({ tenantId, actorLabel: ACTOR }, fn);

  return {
    /**
     * Ask the aggregator what it has paid out, and write it down.
     *
     * A school with no payout account is not an error worth retrying -
     * nobody has finished onboarding it, and that will still be true
     * in thirty seconds. It is logged and the pass reports nothing,
     * so the cycle keeps running and the school starts being imported
     * the day somebody records the account.
     */
    async importSettlements(input: SettlementCycleInput): Promise<CyclePass> {
      try {
        const result = await asWorkflow(input.tenantId, () =>
          settlements.importSettlements(input.days ?? DEFAULT_WINDOW_DAYS),
        );
        // A creator's lines, copied for the platform's payout view (S4-PAY-03).
        // Nothing for a school: it has no creator profile to copy.
        await payouts?.syncQuietly(input.tenantId);
        return {
          recorded: result.recorded,
          matched: result.matched,
          needsAttention: result.needsAttention,
          misdirected: result.misdirected,
          transferFailed: result.transferFailed,
          refundLeftTransfer: result.refundLeftTransfer,
        };
      } catch (error) {
        if (isMissingAccount(error)) {
          logger.log('No payout account yet; nothing to import.');
          return { recorded: 0, matched: 0, needsAttention: [] };
        }
        throw error;
      }
    },

    /**
     * Put a disagreement in front of somebody, every day, until it is
     * dealt with.
     *
     * Deliberately repeated rather than reported once. A settlement
     * whose total does not match what we collected is money that is
     * either missing or was never ours, and the failure mode of a
     * one-off alert is that it is read on a busy Tuesday and forgotten.
     */
    async reportUnreconciled(tenantId: string, settlementIds: string[]): Promise<void> {
      if (settlementIds.length === 0) return;

      await db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, (_client, audit) => {
        for (const id of settlementIds) {
          audit({
            action: 'settlement.unreconciled',
            entityType: 'settlement',
            entityId: id,
            summary:
              'What the aggregator paid out does not match the payments recorded against ' +
              'it. Nothing has been adjusted.',
          });
        }
        return Promise.resolve();
      });

      logger.warn(`${settlementIds.length} payouts do not reconcile.`);
    },

    /**
     * Money in the wrong place, every day until it is not (S2-PAY-07).
     *
     * One event per payment per pass, on the payment's own trail, for the
     * same reason as above. Nothing is moved: what to do about a transfer
     * that failed or a refund the school was never charged for is a person's
     * call, made with the aggregator, not the cycle's.
     */
    async reportTransferTrouble(tenantId: string, trouble: TransferTrouble): Promise<void> {
      const events: Array<{ id: string; action: string; summary: string }> = [
        ...trouble.misdirected.map((id) => ({
          id,
          action: 'payment.transfer_misdirected_unresolved',
          summary:
            'This payment was transferred to an account its order did not name, and still is.',
        })),
        ...trouble.transferFailed.map((id) => ({
          id,
          action: 'payment.transfer_failed_unresolved',
          summary:
            'The transfer of this payment to the school failed and has not gone through since: ' +
            'the money is not with the school.',
        })),
        ...trouble.refundLeftTransfer.map((id) => ({
          id,
          action: 'payment.refund_left_transfer_unresolved',
          summary:
            'This payment was refunded without its transfer being taken back from the school, ' +
            'and still has not been.',
        })),
      ];
      if (events.length === 0) return;

      await db.mutateAsTenant({ tenantId, actorLabel: ACTOR }, (_client, audit) => {
        for (const event of events) {
          audit({
            action: event.action,
            entityType: 'payment',
            entityId: event.id,
            summary: event.summary,
          });
        }
        return Promise.resolve();
      });

      logger.error(
        `${events.length} payments have money in the wrong place: ` +
          `${trouble.misdirected.length} misdirected, ${trouble.transferFailed.length} failed, ` +
          `${trouble.refundLeftTransfer.length} refunded with the transfer standing.`,
      );
    },
  };
}

/** The one refusal that is a state of the world rather than a fault. */
function isMissingAccount(error: unknown): boolean {
  return /no payout account/i.test((error as Error)?.message ?? '');
}
