import type { PoolClient } from 'pg';
import type { CommissionRule, CommissionScope, SellerKind } from '../payments/commission-rule';

/**
 * The open tenant's commission rules (0100, 0162) as commission-rule.ts reads
 * them. The client must be in the open tenant.
 *
 * [refs] narrows to the defaults plus the rules naming one of them - a course
 * entry, a seller tenant, a category slug - so a checkout reads a handful of
 * rows, not the platform's whole history. Without it, every rule of the kind.
 */
export async function commissionRulesFor(
  client: PoolClient,
  sellerKind: SellerKind,
  refs?: readonly (string | null)[],
): Promise<CommissionRule[]> {
  const wanted = refs?.filter((r): r is string => r !== null);
  const { rows } = await client.query<RuleRow>(
    `SELECT ${RULE_COLUMNS}
       FROM network_commission
      WHERE seller_kind = $1
        AND ($2::text[] IS NULL OR scope = 'default' OR scope_ref = ANY($2::text[]))
      ORDER BY effective_from DESC
      LIMIT 2000`,
    [sellerKind, wanted ?? null],
  );
  return rows.map(toRule);
}

export const RULE_COLUMNS = `id, seller_kind, scope, scope_ref, rate_bp, gst_rate_bp, platform_account_ref,
       effective_from, effective_to, promo_label`;

export interface RuleRow {
  id: string;
  seller_kind: SellerKind;
  scope: CommissionScope;
  scope_ref: string | null;
  rate_bp: number;
  gst_rate_bp: number;
  platform_account_ref: string | null;
  effective_from: Date;
  effective_to: Date | null;
  promo_label: string | null;
}

export function toRule(row: RuleRow): CommissionRule {
  return {
    id: row.id,
    sellerKind: row.seller_kind,
    scope: row.scope,
    scopeRef: row.scope_ref,
    rateBp: row.rate_bp,
    gstRateBp: row.gst_rate_bp,
    platformAccountRef: row.platform_account_ref,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    promoLabel: row.promo_label,
  };
}
