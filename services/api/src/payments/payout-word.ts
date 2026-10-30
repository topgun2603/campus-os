import {
  ConflictException,
  NotImplementedException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { Razorpay, RazorpayError, RazorpayUnavailableError } from './razorpay';

/**
 * The aggregator's word about a school's linked account (S2-PAY-19, ADR-0027).
 *
 * `payout_account.status = 'active'` is what lets a school collect and what
 * the network's C4 check reads as its KYC - and whether a linked account has
 * finished KYC is something only Razorpay knows. So the status follows what
 * Route says, recorded beside it, and 0205's trigger refuses an active school
 * account whose recorded word about that same account is not `activated`.
 *
 * Route's word moves the status both ways, but never past a person:
 *
 *   activated    a pending account becomes active. A suspended one stays
 *                suspended: somebody stopped it on purpose, and Route's
 *                activation is not an answer to that.
 *   anything     an active account drops to pending: the school cannot collect
 *   else         until Route activates it again.
 *
 * Stale or unreachable: the last word stands until Route gives another. When
 * Route cannot be asked nothing changes - an account it had activated keeps
 * collecting, and one it had not cannot be made active.
 */

/** The account's words Route sends, as the end of an `account.*` event name. */
export const ROUTE_ACCOUNT_WORDS = new Set([
  'activated',
  'under_review',
  'needs_clarification',
  'suspended',
  'rejected',
]);

export interface Word {
  status: string;
  ref: string;
  at: Date;
}

/** What asking Route came to: its word, no answer, or a refusal. */
export type Heard =
  | { kind: 'word'; word: Word }
  | { kind: 'unreachable'; detail: string }
  | { kind: 'refused'; detail: string };

export async function askRoute(razorpay: Razorpay, ref: string): Promise<Heard> {
  try {
    const account = await razorpay.getLinkedAccount(ref);
    return { kind: 'word', word: { status: statusWord(account.status) ?? 'unknown', ref, at: new Date() } };
  } catch (error) {
    if (error instanceof RazorpayUnavailableError) return { kind: 'unreachable', detail: error.detail };
    // No keys on this deployment: nobody can be asked, which is "no answer".
    if (error instanceof NotImplementedException) return { kind: 'unreachable', detail: 'not configured' };
    if (error instanceof RazorpayError) return { kind: 'refused', detail: error.detail };
    throw error;
  }
}

/** Route's word, as the schema takes it: lower-case letters and underscores. */
export function statusWord(value: string | undefined | null): string | null {
  const word = value?.trim().toLowerCase();
  return word && /^[a-z_]{1,40}$/.test(word) ? word : null;
}

/** Where the status goes on Route's word. A person's suspension is kept. */
export function statusOnWord(status: string, word: string): string {
  if (word === 'activated') return status === 'pending' ? 'active' : status;
  return status === 'active' ? 'pending' : status;
}

export interface WordRow {
  id: string;
  provider_account_ref: string;
  status: string;
  aggregator_status: string | null;
  aggregator_account_ref: string | null;
  aggregator_status_at: Date | null;
}

export const WORD_COLUMNS =
  'id, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at';

/** The recorded word, where it is about `ref`; a word about another account counts for nothing. */
export function recordedWord(row: WordRow | undefined, ref: string): Word | null {
  if (!row?.aggregator_status || row.aggregator_account_ref !== ref || !row.aggregator_status_at) return null;
  return { status: row.aggregator_status, ref, at: row.aggregator_status_at };
}

/**
 * A person asked for `active`, and their own checks have passed: whether it
 * stands. Only on Route's `activated` about this account - fresh if Route
 * answered, otherwise the one recorded. Null when it stands; otherwise Route's
 * answer to refuse with once the transaction commits, or a refusal now.
 */
export async function activationStands(
  client: PoolClient,
  audit: AuditRecorder,
  row: WordRow | undefined,
  word: Word | null,
  heard: Heard,
): Promise<Heard | null> {
  if (word?.status === 'activated') return null;
  /*
   * Route has just said otherwise of the account in force: written down
   * here, and the caller commits it before refusing - so an active account
   * Route no longer activates drops to pending although the request fails.
   */
  if (heard.kind === 'word' && row?.provider_account_ref === heard.word.ref) {
    await recordWord(client, audit, heard.word, 'asked');
    return heard;
  }
  return refuseActivation(heard);
}

/** Why `active` was refused: Route said otherwise, did not know the account, or could not be asked. */
export function refuseActivation(heard: Heard): never {
  if (heard.kind === 'word') {
    throw new ConflictException(
      `Razorpay says this linked account is ${heard.word.status.replaceAll('_', ' ')}, so it cannot ` +
        'be made active. It becomes active by itself when Razorpay activates it.',
    );
  }
  if (heard.kind === 'refused') {
    throw new UnprocessableEntityException(
      `Razorpay did not recognise this linked account (${heard.detail}). Check the id with the aggregator.`,
    );
  }
  throw new ServiceUnavailableException(
    'Razorpay could not be asked whether this linked account is activated, and it has not ' +
      'said so before. Nothing was changed; try again shortly.',
  );
}

/**
 * Writes Route's word onto the school's account, inside the caller's
 * transaction and tenant, with its audit event. The account must still name
 * `word.ref`; a word older than the one recorded about it changes nothing.
 */
export async function recordWord(
  client: PoolClient,
  audit: AuditRecorder,
  word: Word,
  source: 'webhook' | 'asked',
): Promise<'applied' | 'ignored' | 'unknown'> {
  const { rows } = await client.query<WordRow>(`SELECT ${WORD_COLUMNS} FROM payout_account FOR UPDATE`);
  const row = rows[0];
  if (!row || row.provider_account_ref !== word.ref) {
    audit({
      action: 'settlement.account_aggregator_unmatched',
      entityType: 'payout_account',
      entityId: row?.id,
      summary: `Razorpay said ${word.status} of ${word.ref}, which is not this school's linked account`,
    });
    return 'unknown';
  }
  const before = recordedWord(row, word.ref);
  if (before && word.at.getTime() < before.at.getTime()) {
    audit({
      action: 'settlement.account_aggregator_stale',
      entityType: 'payout_account',
      entityId: row.id,
      summary: `Razorpay ${word.status} from before its latest word (${before.status}); ignored`,
    });
    return 'ignored';
  }
  const status = statusOnWord(row.status, word.status);
  if (before?.status === word.status && status === row.status && source === 'webhook') {
    audit({
      action: 'settlement.account_aggregator_replayed',
      entityType: 'payout_account',
      entityId: row.id,
      summary: `Razorpay ${word.status} again; nothing to change`,
    });
    return 'ignored';
  }
  await client.query(
    `UPDATE payout_account
        SET status = $1, aggregator_status = $2, aggregator_account_ref = $3, aggregator_status_at = $4
      WHERE id = $5`,
    [status, word.status, word.ref, word.at, row.id],
  );
  const moved = status !== row.status;
  audit({
    action: 'settlement.account_aggregator_said',
    entityType: 'payout_account',
    entityId: row.id,
    summary:
      `Razorpay says ${word.ref} is ${word.status}` +
      (moved ? `; the payout account went from ${row.status} to ${status}` : ''),
    before: { status: row.status, aggregatorStatus: row.aggregator_status },
    after: { status, aggregatorStatus: word.status, source },
  });
  return 'applied';
}
