import { UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { creatorKycWords } from './creator-kyc-gate';

/**
 * ADR-0014's C4 seller check, for a creator (ADR-0020, S4-PAY-04).
 *
 * A school sells when its campus has a GSTIN, an active linked account and an
 * invoice series. A creator sells when:
 *
 *   creator_kyc   their KYC is active - PAN, bank, their own Route linked
 *                 account (S4-PAY-01, 0160);
 *   creator_gst   they have a GSTIN, or have declared their turnover below
 *                 the registration threshold (owner question J, default
 *                 allowed) - the declaration sells unregistered, on a bill
 *                 of supply with no GST;
 *   creator_gstin_to_charge_gst
 *                 and an unregistered creator does not charge GST: a course
 *                 priced with a rate needs the GSTIN to charge it under.
 *
 * The series is not a gap for a creator. They get none at sign-up, and the
 * checkout opens theirs on the first sale of a year (`creatorSeries`).
 *
 * Read inside the caller's transaction, under its tenant: the tenant's own
 * kind, its own KYC row (locked FOR SHARE, so a suspension waits for a
 * checkout already opening to commit rather than slipping between the check
 * and the order) and its own profile. Nothing of any other tenant.
 */
export interface CreatorSeller {
  /** The KYC state that stops a sale, or null when it is active. */
  kycBlock: string | null;
  /** The creator's GSTIN, as app_campus_gst finds it for their campus. */
  gstin: string | null;
  /** They declared their turnover below the threshold. */
  declaredBelowThreshold: boolean;
  /** Selling now would be unregistered: no GSTIN, under the declaration. */
  unregistered: boolean;
}

/** Null when the caller's tenant is not a creator's; otherwise where they stand. */
export async function creatorSeller(client: PoolClient, branchId: string): Promise<CreatorSeller | null> {
  const { rows } = await client.query<{
    kind: string;
    gstin: string | null;
    declared: boolean;
  }>(
    `SELECT t.kind,
            (SELECT g.gstin FROM app_campus_gst($1) g) AS gstin,
            EXISTS (SELECT 1 FROM creator_profile p WHERE p.turnover_below_threshold_at IS NOT NULL) AS declared
       FROM tenant t WHERE t.id = app_current_tenant_id()`,
    [branchId],
  );
  const row = rows[0];
  if (!row || row.kind !== 'creator') return null;
  const kyc = await client.query<{ state: string }>('SELECT state FROM creator_kyc FOR SHARE');
  const state = kyc.rows[0]?.state ?? 'not_started';
  return {
    kycBlock: state === 'active' ? null : state,
    gstin: row.gstin,
    declaredBelowThreshold: row.declared,
    unregistered: !row.gstin && row.declared,
  };
}

/** What a creator still lacks before a course at this rate can be sold. */
export function creatorSellerGaps(seller: CreatorSeller, gstRateBp: number): string[] {
  const gaps: string[] = [];
  if (seller.kycBlock) gaps.push('creator_kyc');
  if (!seller.gstin && !seller.declaredBelowThreshold) gaps.push('creator_gst');
  else if (!seller.gstin && gstRateBp > 0) gaps.push('creator_gstin_to_charge_gst');
  return gaps;
}

/**
 * Refuses, in words, a creator who cannot sell a course at this rate; returns
 * where they stand otherwise. Null for a tenant that is not a creator's.
 */
export async function assertCreatorSeller(
  client: PoolClient,
  branchId: string,
  gstRateBp: number,
): Promise<CreatorSeller | null> {
  const seller = await creatorSeller(client, branchId);
  if (!seller) return null;
  if (seller.kycBlock) {
    throw new UnprocessableEntityException({
      message:
        `This creator’s KYC ${creatorKycWords(seller.kycBlock)}, so nothing of theirs can be sold until it is ` +
        'active: PAN, a bank account and a verified Route linked account in their own name.',
      code: 'creator_kyc_not_active',
      kycState: seller.kycBlock,
    });
  }
  if (!seller.gstin && !seller.declaredBelowThreshold) {
    throw new UnprocessableEntityException({
      message:
        'This creator has neither recorded a GSTIN nor declared their turnover below the GST registration ' +
        'threshold, so a sale could not be given the right bill. Do one of the two first.',
      code: 'creator_gst_undeclared',
    });
  }
  if (!seller.gstin && gstRateBp > 0) {
    throw new UnprocessableEntityException({
      message:
        'This creator is not registered for GST, so they cannot charge it. Price the course with no GST, ' +
        'or record their GSTIN first.',
      code: 'creator_unregistered_charges_gst',
    });
  }
  return seller;
}

/** The prefix a creator's series opens with: five characters at most (0016). */
const PREFIX: Record<CreatorSupply, string> = {
  bill_of_supply: 'BOS',
  taxable: 'INV',
  exempt: 'EX',
};

export type CreatorSupply = 'bill_of_supply' | 'taxable' | 'exempt';

/**
 * The creator's own series for this supply and financial year, opened when
 * they have none. A school sets up its own series; a creator has no finance
 * office and no cell to do it with (R on invoicing_payments), so their first
 * sale of a year opens it - with last year's prefix and width when there was
 * one. Audited, in the caller's transaction, by the caller's recorder.
 */
export async function creatorSeries(
  client: PoolClient,
  branchId: string,
  supply: CreatorSupply,
  audit: AuditRecorder,
): Promise<string> {
  const find = () =>
    client.query<{ id: string }>(
      `SELECT id FROM invoice_series
        WHERE branch_id = $1 AND supply = $2 AND financial_year = app_financial_year(now())`,
      [branchId, supply],
    );
  const found = (await find()).rows[0]?.id;
  if (found) return found;

  const made = await client.query<{ id: string; prefix: string; financial_year: string }>(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
     SELECT app_current_tenant_id(), $1, $2, app_financial_year(now()),
            coalesce(last.prefix, $3), coalesce(last.width, 5)
       FROM (SELECT 1) one
       LEFT JOIN LATERAL (
         SELECT prefix, width FROM invoice_series
          WHERE branch_id = $1 AND supply = $2
          ORDER BY financial_year DESC LIMIT 1
       ) last ON true
     ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING
     RETURNING id, prefix, financial_year`,
    [branchId, supply, PREFIX[supply]],
  );
  const row = made.rows[0];
  if (row) {
    audit({
      action: 'invoice_series.opened',
      entityType: 'invoice_series',
      entityId: row.id,
      branchId,
      summary: `The creator’s ${supply.replaceAll('_', ' ')} series for ${row.financial_year}, prefix ${row.prefix}`,
      after: { supply, financialYear: row.financial_year, prefix: row.prefix },
    });
    return row.id;
  }
  // Opened by a checkout racing this one, which has committed.
  const raced = (await find()).rows[0]?.id;
  if (!raced) throw new Error(`No ${supply} series for branch ${branchId}`);
  return raced;
}
