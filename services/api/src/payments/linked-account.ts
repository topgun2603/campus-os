import { UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { assertCreatorCanSell } from './creator-kyc-gate';
import type { SchoolDestination } from './razorpay';

/**
 * Where a school's money goes, read at the moment an order is opened.
 *
 * ADR-0007: "A school with no linked account can be invoiced and cannot
 * collect." This is the "cannot collect", and every path that opens an
 * aggregator order calls it before the order exists - fees, mandate
 * registrations, mandate debits and course sales alike.
 *
 * **Only an active account collects**, and a school's account is active only
 * while Razorpay's recorded word about it is `activated` (S2-PAY-19; 0205's
 * trigger refuses it otherwise). `pending` means the aggregator has not
 * finished KYC, and `suspended` means somebody stopped it on purpose;
 * whether Route would accept a transfer to either has not been checked
 * against a live account, and the cost of guessing wrong is a parent's
 * money with nowhere settled to go. Refusing is the conservative answer
 * and the owner can relax it (S2-PAY-05, open question).
 *
 * **Locked for the rest of the caller's transaction.** `FOR SHARE`, so a
 * change of account waits for an order being opened against the old one
 * to commit, rather than the row recording a destination that was
 * replaced between the read and the write.
 *
 * Inside the caller's transaction and therefore under its tenant: row
 * level security is what makes "this school's account" mean this school's,
 * and another school's account cannot be read here even by mistake.
 */
export async function collectingDestination(client: PoolClient): Promise<SchoolDestination> {
  // A creator collects nothing until their KYC is active (S4-PAY-01, ADR-0020).
  await assertCreatorCanSell(client);
  const { rows } = await client.query<{
    provider_account_ref: string;
    status: string;
    aggregator_status: string | null;
  }>(
    `SELECT provider_account_ref, status, aggregator_status
       FROM payout_account
      WHERE provider = 'razorpay'
      FOR SHARE`,
  );
  const row = rows[0];
  if (!row) {
    throw new UnprocessableEntityException(
      'This school has no linked account with the payment aggregator yet, so it can raise ' +
        'invoices but cannot collect payment. Record the linked account first.',
    );
  }
  if (row.status !== 'active') {
    const said = row.aggregator_status
      ? ` (Razorpay last said ${row.aggregator_status.replaceAll('_', ' ')})`
      : '';
    throw new UnprocessableEntityException(
      `This school’s linked account is ${row.status}${said}, so it cannot collect payment until ` +
        'the aggregator has activated it.',
    );
  }
  return { linkedAccount: row.provider_account_ref };
}
