import { randomBytes } from 'node:crypto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { AuthService, type DeviceInfo, type TokenPair } from './auth.service';
import {
  CHALLENGE_MAX_ATTEMPTS,
  base32Encode,
  hashToken,
  matchingStep,
  newRecoveryCode,
  normaliseRecoveryCode,
  openSecret,
  otpauthUrl,
  sealSecret,
  type SignInMethod,
} from './two-factor';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECOVERY_CODES = 10;

interface Challenge {
  id: string;
  user_id: string;
  method: SignInMethod;
  full_name: string;
  email: string | null;
}

/**
 * The second half of a platform operator's sign-in (S4-PLT-46). Each call finds
 * its school from the challenge, spends an attempt before checking anything, and
 * starts the session in the same transaction that spends the challenge. A spent
 * challenge is thrown, rolling back a transaction that only read, as refresh does.
 */
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private tenantOf(token: string): string {
    const tenantId = token.split('.')[0];
    if (!tenantId || !UUID.test(tenantId)) throw this.spent();
    return tenantId;
  }

  private spent(): UnauthorizedException {
    return new UnauthorizedException('That sign-in has expired. Sign in again.');
  }

  private async live(client: PoolClient, token: string): Promise<Challenge | null> {
    const { rows } = await client.query<Challenge>(
      `SELECT c.id, c.user_id, c.method, u.full_name, u.email
         FROM two_factor_challenge c
         JOIN app_user u ON u.id = c.user_id AND u.status <> 'disabled'
        WHERE c.token_hash = $1 AND c.consumed_at IS NULL AND c.expires_at > now()
          AND c.attempts < $2
        FOR UPDATE OF c`,
      [hashToken(token), CHALLENGE_MAX_ATTEMPTS],
    );
    return rows[0] ?? null;
  }

  /** The secret for the app to hold. The same one until it is confirmed, so a reload does not void a scan. */
  async enrol(token: string): Promise<{ secret: string; otpauthUrl: string }> {
    const tenantId = this.tenantOf(token);
    return this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const challenge = await this.live(client, token);
      if (!challenge) throw this.spent();
      const { rows } = await client.query<{ secret_enc: string; confirmed_at: Date | null }>(
        'SELECT secret_enc, confirmed_at FROM operator_two_factor WHERE user_id = $1',
        [challenge.user_id],
      );
      const existing = rows[0];
      if (existing?.confirmed_at) throw new ConflictException('An authenticator app is already set up for this account.');
      const secret = existing ? openSecret(existing.secret_enc) : randomBytes(20);
      if (!existing) {
        await client.query('INSERT INTO operator_two_factor (user_id, tenant_id, secret_enc) VALUES ($1, $2, $3)', [
          challenge.user_id,
          tenantId,
          sealSecret(secret),
        ]);
      }
      audit({
        action: 'auth.two_factor_setup_started',
        entityType: 'app_user',
        entityId: challenge.user_id,
        summary: 'Authenticator setup opened',
      });
      const text = base32Encode(secret);
      return { secret: text, otpauthUrl: otpauthUrl(text, challenge.email ?? challenge.full_name) };
    });
  }

  /** The first code proves the app holds the secret. The recovery codes are shown once, here. */
  async confirm(token: string, code: string, device: DeviceInfo): Promise<TokenPair & { recoveryCodes: string[] }> {
    const tenantId = this.tenantOf(token);
    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const challenge = await this.live(client, token);
      if (!challenge) throw this.spent();
      await client.query('UPDATE two_factor_challenge SET attempts = attempts + 1 WHERE id = $1', [challenge.id]);
      const { rows } = await client.query<{ secret_enc: string; confirmed_at: Date | null }>(
        'SELECT secret_enc, confirmed_at FROM operator_two_factor WHERE user_id = $1 FOR UPDATE',
        [challenge.user_id],
      );
      const row = rows[0];
      if (!row || row.confirmed_at) throw this.spent();
      const step = matchingStep(openSecret(row.secret_enc), code.trim(), 0);
      if (step === null) {
        audit({
          action: 'auth.two_factor_failed',
          entityType: 'app_user',
          entityId: challenge.user_id,
          summary: 'Wrong code while setting up the authenticator',
        });
        return 'wrong' as const;
      }
      await client.query('UPDATE operator_two_factor SET confirmed_at = now(), last_step = $2 WHERE user_id = $1', [
        challenge.user_id,
        step,
      ]);
      const recoveryCodes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
      for (const recovery of recoveryCodes) {
        await client.query('INSERT INTO operator_recovery_code (tenant_id, user_id, code_hash) VALUES ($1, $2, $3)', [
          tenantId,
          challenge.user_id,
          hashToken(recovery),
        ]);
      }
      await client.query('UPDATE two_factor_challenge SET consumed_at = now() WHERE id = $1', [challenge.id]);
      audit({
        action: 'auth.two_factor_enrolled',
        entityType: 'app_user',
        entityId: challenge.user_id,
        summary: `Authenticator set up, ${RECOVERY_CODES} recovery codes issued`,
      });
      const pair = await this.auth.startSession(client, audit, tenantId, { id: challenge.user_id, full_name: challenge.full_name }, challenge.method, device);
      return { ...pair, recoveryCodes };
    });
    if (outcome === 'wrong') throw new UnauthorizedException('That code is not right. Check the time on your phone and try the next one.');
    return outcome;
  }

  /** A code from the app, or a recovery code, which works once. */
  async verify(token: string, code: string, device: DeviceInfo): Promise<TokenPair> {
    const tenantId = this.tenantOf(token);
    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const challenge = await this.live(client, token);
      if (!challenge) throw this.spent();
      await client.query('UPDATE two_factor_challenge SET attempts = attempts + 1 WHERE id = $1', [challenge.id]);
      const { rows } = await client.query<{ secret_enc: string; last_step: string }>(
        'SELECT secret_enc, last_step FROM operator_two_factor WHERE user_id = $1 AND confirmed_at IS NOT NULL FOR UPDATE',
        [challenge.user_id],
      );
      const row = rows[0];
      if (!row) throw this.spent();

      const given = code.trim();
      let proved = false;
      if (/^\d{6}$/.test(given)) {
        const step = matchingStep(openSecret(row.secret_enc), given, Number(row.last_step));
        if (step !== null) {
          await client.query('UPDATE operator_two_factor SET last_step = $2 WHERE user_id = $1', [challenge.user_id, step]);
          proved = true;
        }
      } else {
        const used = await client.query(
          `UPDATE operator_recovery_code SET used_at = now()
            WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
          [challenge.user_id, hashToken(normaliseRecoveryCode(given))],
        );
        if (used.rowCount) {
          proved = true;
          audit({
            action: 'auth.recovery_code_used',
            entityType: 'app_user',
            entityId: challenge.user_id,
            summary: 'Signed in with a recovery code',
          });
        }
      }
      if (!proved) {
        audit({
          action: 'auth.two_factor_failed',
          entityType: 'app_user',
          entityId: challenge.user_id,
          summary: 'Wrong second factor',
        });
        return 'wrong' as const;
      }
      await client.query('UPDATE two_factor_challenge SET consumed_at = now() WHERE id = $1', [challenge.id]);
      return this.auth.startSession(client, audit, tenantId, { id: challenge.user_id, full_name: challenge.full_name }, challenge.method, device);
    });
    if (outcome === 'wrong') throw new UnauthorizedException('That code is not right.');
    return outcome;
  }
}
