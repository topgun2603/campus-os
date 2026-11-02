import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { FirebaseIdentity } from '../auth/firebase';

/**
 * The marketplace's Google and email sign-in (S4-PUB-26, ADR-0030): what is
 * shared between the open learning sign-up and the creator sign-in.
 *
 * Each refusal carries a `reason` beside its message, so a client can say the
 * right thing without reading the API's words: `firebase_off` (this
 * deployment has not switched Firebase on - the phone code still works),
 * `firebase_token` (the sign-in could not be checked: start it again),
 * `no_account` (the proved email holds no account - offer sign-up).
 */
export type FirebasePurpose = 'sign_in' | 'sign_up' | 'link';

/** Records what Firebase proved, in the transaction's own tenant. Migration 0238. */
export async function recordFirebaseProof(
  client: PoolClient,
  tenantId: string,
  who: FirebaseIdentity,
  purpose: FirebasePurpose,
): Promise<void> {
  await client.query(
    `INSERT INTO firebase_proof (tenant_id, uid, email, phone, provider, purpose)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [tenantId, who.uid.slice(0, 128), who.email, who.phone, who.provider.slice(0, 40), purpose],
  );
}

export const firebaseOff = (): ServiceUnavailableException =>
  new ServiceUnavailableException({
    statusCode: 503,
    message: 'Google and email sign-in are not set up on this server. Use a phone code.',
    reason: 'firebase_off',
  });

export const firebaseTokenRefused = (): UnauthorizedException =>
  new UnauthorizedException({
    statusCode: 401,
    message: 'That Google or email sign-in could not be checked. Start it again.',
    reason: 'firebase_token',
  });

export const noMarketAccount = (): NotFoundException =>
  new NotFoundException({
    statusCode: 404,
    message: 'No account uses this email yet.',
    reason: 'no_account',
  });

export const emailInUse = (): ConflictException =>
  new ConflictException({ statusCode: 409, message: 'This email is another account’s.', reason: 'email_in_use' });

/**
 * Runs a write that may meet a unique index - an email another account
 * already holds - without losing the transaction: a savepoint, rolled back
 * to on a unique violation, which then reads as `false`.
 */
export async function unlessTaken(client: PoolClient, write: () => Promise<boolean>): Promise<boolean> {
  await client.query('SAVEPOINT unless_taken');
  try {
    const done = await write();
    await client.query('RELEASE SAVEPOINT unless_taken');
    return done;
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      await client.query('ROLLBACK TO SAVEPOINT unless_taken');
      return false;
    }
    throw error;
  }
}
