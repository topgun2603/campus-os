import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { MarketFeeChange, MarketFeeTerms, SetMarketFee } from './marketplace.dto';
import { cashOpen } from './shop-place';

/**
 * The buyer's platform fee (S4-MKT-10, ADR-0032 rule 7). The buyer pays it, not
 * the seller. An operator changes it by adding a dated row; nothing is edited, so
 * what any day charged can be read back, and an order snapshots its own.
 */
export interface FeeTerms {
  rateBp: number;
  gstRateBp: number;
}

/** Until an operator sets one: the owner's starting figure. */
export const DEFAULT_FEE: FeeTerms = { rateBp: 500, gstRateBp: 1800 };

/**
 * ADR-0015's rounding, on the goods with their GST and before delivery: the fee
 * floored, its GST half up. Per seller's part, because a cash order pays each shop
 * its own (S4-MKT-07). The database checks the sum at commit.
 */
export function feeOf(goodsPaise: number, terms: FeeTerms): { fee: number; feeGst: number } {
  const fee = Math.floor((goodsPaise * terms.rateBp) / 10000);
  return { fee, feeGst: Math.floor((fee * terms.gstRateBp + 5000) / 10000) };
}

/** The fee in force now. The caller's transaction must be in the platform tenant. */
export async function feeInForce(client: PoolClient): Promise<FeeTerms & { since: Date | null }> {
  const { rows } = await client.query<{ rate_bp: number; gst_rate_bp: number; effective_from: Date }>(
    'SELECT rate_bp, gst_rate_bp, effective_from FROM market_fee WHERE effective_from <= now() ORDER BY effective_from DESC LIMIT 1',
  );
  const row = rows[0];
  return row ? { rateBp: row.rate_bp, gstRateBp: row.gst_rate_bp, since: row.effective_from } : { ...DEFAULT_FEE, since: null };
}

@Injectable()
export class MarketFeeService {
  constructor(private readonly db: DatabaseService) {}

  /** What a buyer is charged today, for the storefront to show before they pay. */
  async current(): Promise<MarketFeeTerms> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new ServiceUnavailableException('The marketplace is not set up.');
    const terms = await this.db.withTenant(platformId, feeInForce);
    return { rateBp: terms.rateBp, gstRateBp: terms.gstRateBp, since: terms.since?.toISOString() ?? null, cashOpen: cashOpen() };
  }

  /** Every change, newest first, with who made it and why. */
  async history(): Promise<MarketFeeChange[]> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new ServiceUnavailableException('The marketplace is not set up.');
    return this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<{ id: string; rate_bp: number; gst_rate_bp: number; effective_from: Date; reason: string; created_by_label: string; created_at: Date }>(
        'SELECT id, rate_bp, gst_rate_bp, effective_from, reason, created_by_label, created_at FROM market_fee ORDER BY effective_from DESC LIMIT 100',
      );
      return rows.map(toChange);
    });
  }

  /** A new rate from now or from a later date. Orders already placed keep what they were charged. */
  async set(body: SetMarketFee): Promise<MarketFeeChange> {
    const from = body.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
    // A minute's grace for a clock, and no more: a past date would rewrite what a day charged.
    if (from.getTime() < Date.now() - 60_000) {
      throw new UnprocessableEntityException({ statusCode: 422, message: 'A new fee starts now or later, never in the past.', field: 'effectiveFrom' });
    }
    const reason = body.reason.trim();
    if (!reason) throw new UnprocessableEntityException({ statusCode: 422, message: 'Say why the fee is changing.', field: 'reason' });
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string; rate_bp: number; gst_rate_bp: number; effective_from: Date; reason: string; created_by_label: string; created_at: Date }>(
        `INSERT INTO market_fee (tenant_id, rate_bp, gst_rate_bp, effective_from, reason, created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, effective_from) DO NOTHING
         RETURNING id, rate_bp, gst_rate_bp, effective_from, reason, created_by_label, created_at`,
        [body.rateBp, body.gstRateBp ?? DEFAULT_FEE.gstRateBp, from, reason, context?.userId, context?.actorLabel ?? 'An operator'],
      );
      const row = rows[0];
      if (!row) throw new UnprocessableEntityException({ statusCode: 422, message: 'A fee already starts at that moment.', field: 'effectiveFrom' });
      audit({ action: 'market_fee.set', entityType: 'market_fee', entityId: row.id, summary: `Buyer's platform fee set to ${row.rate_bp / 100}% from ${from.toISOString()}: ${reason}`, after: { rateBp: row.rate_bp, gstRateBp: row.gst_rate_bp, effectiveFrom: from.toISOString() } });
      return toChange(row);
    });
  }
}

function toChange(r: { id: string; rate_bp: number; gst_rate_bp: number; effective_from: Date; reason: string; created_by_label: string; created_at: Date }): MarketFeeChange {
  return { id: r.id, rateBp: r.rate_bp, gstRateBp: r.gst_rate_bp, effectiveFrom: r.effective_from.toISOString(), reason: r.reason, setBy: r.created_by_label, setAt: r.created_at.toISOString() };
}
