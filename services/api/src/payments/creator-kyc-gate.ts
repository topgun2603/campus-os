import { UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';

/**
 * Whether the tenant of the caller's transaction may sell: anything but a
 * creator may, as far as this rule goes, and a creator only once their KYC is
 * active (ADR-0020 section 3, S4-PAY-01).
 *
 * Read inside the caller's transaction, under its tenant: the tenant's own
 * kind and its own creator_kyc row, nothing of anybody else's. Migration 0160
 * is the same rule as a trigger beneath every order, payment, network offer
 * and payout account; this is the refusal a person can read, given first.
 *
 * Null when selling is allowed; otherwise the KYC state that stops it.
 */
export async function creatorKycBlock(client: PoolClient, lock = false): Promise<string | null> {
  const { rows } = await client.query<{ kind: string; state: string | null }>(
    `SELECT t.kind, (SELECT k.state FROM creator_kyc k WHERE k.tenant_id = t.id) AS state
       FROM tenant t WHERE t.id = app_current_tenant_id()`,
  );
  const row = rows[0];
  if (!row || row.kind !== 'creator') return null;
  let state = row.state;
  if (lock) {
    // FOR SHARE: a suspension waits for the caller's transaction to commit,
    // rather than landing between this read and what the caller does with it.
    const locked = await client.query<{ state: string }>('SELECT state FROM creator_kyc FOR SHARE');
    state = locked.rows[0]?.state ?? null;
  }
  return state === 'active' ? null : (state ?? 'not_started');
}

const WORDS: Record<string, string> = {
  not_started: 'has not been started',
  draft: 'has not been submitted',
  submitted: 'is waiting to be verified',
  needs_info: 'needs more information',
  rejected: 'was rejected',
  suspended: 'is suspended',
};

export function creatorKycWords(state: string): string {
  return WORDS[state] ?? `is ${state}`;
}

/** Refuses, in words, when the caller's tenant is a creator whose KYC is not active. */
export async function assertCreatorCanSell(client: PoolClient): Promise<void> {
  const block = await creatorKycBlock(client);
  if (!block) return;
  throw new UnprocessableEntityException({
    message:
      `This creator’s KYC ${creatorKycWords(block)}, so nothing of theirs can be sold until it is ` +
      'active: PAN, a bank account and a verified Route linked account in their own name.',
    code: 'creator_kyc_not_active',
    kycState: block,
  });
}
