import { Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { SettlementsService } from '../payments/settlements.service';
import { DEFAULT_WINDOW_DAYS } from './settlement.shared';
import type { CyclePass, SettlementActivities, SettlementCycleInput } from './settlement.shared';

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
        return {
          recorded: result.recorded,
          matched: result.matched,
          needsAttention: result.needsAttention,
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
  };
}

/** The one refusal that is a state of the world rather than a fault. */
function isMissingAccount(error: unknown): boolean {
  return /no payout account/i.test((error as Error)?.message ?? '');
}
