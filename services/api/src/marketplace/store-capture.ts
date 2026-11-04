import { Logger } from '@nestjs/common';
import type { DatabaseService } from '../database/database.service';
import type { RazorpayPaymentEntity } from '../payments/payments.service';

const logger = new Logger('StoreCapture');

/**
 * A signed capture for a marketplace checkout (S4-MKT-06). Applied once. A wrong
 * amount moves nothing and says so, exactly as a fee payment's does. A plain
 * function so the webhook, in the payments module, needs nothing of this one.
 */
export function applyStoreCapture(db: DatabaseService, tenantId: string, id: string, entity: RazorpayPaymentEntity): Promise<'applied' | 'ignored'> {
  return db.mutateAsTenant({ tenantId, actorLabel: 'Razorpay webhook' }, async (client, audit) => {
    const { rows } = await client.query<{ status: string; total_paise: string; branch_id: string }>('SELECT status, total_paise, branch_id FROM store_checkout WHERE id = $1 FOR UPDATE', [id]);
    const row = rows[0];
    if (!row || row.status === 'paid') {
      audit({ action: 'store_checkout.capture_replayed', entityType: 'store_checkout', entityId: id, summary: 'A capture already recorded arrived again.' });
      return 'ignored' as const;
    }
    if (row.status === 'cancelled') {
      // Money for an order the buyer called off. Not credited; a person must return it.
      logger.error(`Checkout ${id}: captured ${entity.amount} after it was cancelled. Refund it.`);
      audit({ action: 'store_checkout.capture_after_cancel', entityType: 'store_checkout', entityId: id, branchId: row.branch_id, summary: 'Money arrived for a cancelled order. It must be refunded.', after: { razorpayId: entity.id, amount: entity.amount } });
      return 'ignored' as const;
    }
    if (Number(entity.amount) !== Number(row.total_paise)) {
      logger.error(`Checkout ${id}: captured ${entity.amount} against ${row.total_paise} asked`);
      audit({ action: 'store_checkout.amount_mismatch', entityType: 'store_checkout', entityId: id, branchId: row.branch_id, summary: 'The amount captured is not the amount asked', after: { captured: entity.amount, expected: row.total_paise, razorpayId: entity.id } });
      return 'ignored' as const;
    }
    await client.query("UPDATE store_checkout SET status = 'paid', provider_payment_id = $2, provider_payload = $3 WHERE id = $1", [id, entity.id, JSON.stringify({ capture: entity })]);
    await client.query("UPDATE store_order SET status = 'paid', escrow_state = 'held' WHERE checkout_id = $1", [id]);
    audit({ action: 'store_checkout.paid', entityType: 'store_checkout', entityId: id, branchId: row.branch_id, summary: 'Paid. Each seller\u2019s share is held until they ship.', after: { razorpayId: entity.id, amountPaise: Number(entity.amount) } });
    return 'applied' as const;
  });
}
