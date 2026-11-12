import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { currentContext } from '../database/tenant-context';
import { firebaseProject, verifyFirebaseToken } from './firebase';
import { twoFactorGate, twoFactorNeeded, type TwoFactorStep } from './two-factor';
import { PASSWORD_MIN_LENGTH, hashPassword, needsRehash, verifyPassword } from './password';
import { ACCESS_TOKEN_SECONDS, TokensService, REFRESH_TOKEN_DAYS, hashRefreshToken } from './tokens.service';
import type { AccessTokenClaims } from './tokens.service';
import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_REQUESTS,
  OTP_REQUEST_WINDOW_MINUTES,
  OTP_TTL_SECONDS,
  OtpSender,
  generateOtpCode,
} from './otp';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * A hash of a password nobody has, used to spend the same time verifying a
 * sign-in for an address that does not exist as for one that does. Without it,
 * response time answers "is this person a parent at this school".
 */
const DUMMY_HASH =
  'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** Staff accounts lock after this many consecutive failures. */
const PASSWORD_MAX_FAILURES = 10;
const PASSWORD_LOCK_MINUTES = 15;

/** The tenant id that leads a refresh token. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
    private readonly otpSender: OtpSender,
  ) {}

  async tenantIdFor(slug: string): Promise<string> {
    const id = await this.db.resolveTenantBySlug(slug);
    // The same error as a wrong password. Which schools exist is public, but
    // this endpoint is not the place to confirm it.
    if (!id) throw new UnauthorizedException('Sign-in failed.');
    return id;
  }

  // ------------------------------------------------------------------- OTP

  /**
   * Always succeeds from the caller's point of view, whether or not the number
   * belongs to anyone.
   *
   * A different response for an unknown number turns this endpoint into a way
   * to ask "does this child attend this school", which is exactly the question
   * a stranger should not be able to ask a million times.
   */
  async requestOtp(tenantSlug: string, phone: string): Promise<void> {
    const tenantId = await this.tenantIdFor(tenantSlug);
    const code = generateOtpCode(phone);
    const codeHash = await hashPassword(code);

    const sent = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const recent = await client.query<{ count: string }>(
        `SELECT count(*) FROM otp_challenge
          WHERE phone = $1 AND created_at > now() - ($2::int || ' minutes')::interval`,
        [phone, OTP_REQUEST_WINDOW_MINUTES],
      );

      if (Number(recent.rows[0]?.count ?? 0) >= OTP_MAX_REQUESTS) {
        // Recorded, because a burst of these against many numbers is what an
        // enumeration attempt looks like from the inside.
        audit({
          action: 'auth.otp_throttled',
          entityType: 'otp_challenge',
          summary: `Too many codes requested for ${phone}`,
        });
        return false;
      }

      await client.query(
        `INSERT INTO otp_challenge (tenant_id, phone, code_hash, expires_at, max_attempts)
         VALUES ($1, $2, $3, now() + ($4::int || ' seconds')::interval, $5::int)`,
        [tenantId, phone, codeHash, OTP_TTL_SECONDS, OTP_MAX_ATTEMPTS],
      );

      audit({
        action: 'auth.otp_requested',
        entityType: 'otp_challenge',
        summary: `Code sent to ${phone}`,
      });
      return true;
    });

    if (!sent) {
      // Throttling is the one case worth telling the truth about: a caller who
      // is not attacking needs to know to wait rather than to keep trying.
      throw new HttpException(
        'Too many codes requested. Try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const tenantName = await this.tenantName(tenantId);
    await this.otpSender.send({ phone, code, tenantName, expiresInSeconds: OTP_TTL_SECONDS });
  }

  async verifyOtp(
    tenantSlug: string,
    phone: string,
    code: string,
    device: DeviceInfo,
  ): Promise<TokenPair> {
    const tenantId = await this.tenantIdFor(tenantSlug);

    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const challengeId = await this.consumeOtp(client, audit, phone, code);
      if (!challengeId) return null;
      const challenge = { id: challengeId };

      const user = await client.query<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM app_user WHERE phone = $1 AND status <> 'disabled'",
        [phone],
      );

      if (!user.rows[0]) {
        // The code was right but the number is not a user here. Same outcome as
        // a wrong code, so that a correct guess still reveals nothing.
        audit({
          action: 'auth.otp_failed',
          entityType: 'otp_challenge',
          entityId: challenge.id,
          summary: `Correct code for ${phone}, which is not a user of this school`,
        });
        return null;
      }

      return this.firstProof(client, audit, tenantId, user.rows[0], 'otp', device);
    });

    if (!outcome) throw new UnauthorizedException('That code is not valid.');
    return this.tokensOr401(outcome);
  }

  /**
   * Checks a code against the live challenge for a number and, when it is
   * right, spends it. Returns the challenge id, or null for every way of being
   * wrong - no challenge, a wrong code, a burnt one - each audited.
   *
   * Runs inside the caller's transaction and tenant, so that what a correct
   * code unlocks - a session here, an open learning sign-up (S3-API-09) -
   * happens in the same transaction that consumed it, or not at all.
   */
  async consumeOtp(
    client: PoolClient,
    audit: AuditRecorder,
    phone: string,
    code: string,
  ): Promise<string | null> {
    const { rows } = await client.query<{
      id: string;
      code_hash: string;
      attempts: number;
      max_attempts: number;
    }>(
      `SELECT id, code_hash, attempts, max_attempts FROM otp_challenge
        WHERE phone = $1 AND consumed_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1
        FOR UPDATE`,
      [phone],
    );

    const challenge = rows[0];
    if (!challenge) {
      audit({
        action: 'auth.otp_failed',
        entityType: 'otp_challenge',
        summary: `No live challenge for ${phone}`,
      });
      return null;
    }

    // Counted before the code is checked. If this ran afterwards, a client
    // that abandons the request mid-verification would get free guesses.
    const bumped = await client.query<{ attempts: number }>(
      'UPDATE otp_challenge SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts',
      [challenge.id],
    );
    const attempts = bumped.rows[0]?.attempts ?? challenge.max_attempts;

    const correct = await verifyPassword(code, challenge.code_hash);

    if (!correct) {
      if (attempts >= challenge.max_attempts) {
        // Burn it. Otherwise the attacker simply keeps going on the same
        // challenge until it expires.
        await client.query('UPDATE otp_challenge SET consumed_at = now() WHERE id = $1', [
          challenge.id,
        ]);
      }
      audit({
        action: 'auth.otp_failed',
        entityType: 'otp_challenge',
        entityId: challenge.id,
        summary: `Wrong code for ${phone} (attempt ${attempts} of ${challenge.max_attempts})`,
      });
      return null;
    }

    await client.query('UPDATE otp_challenge SET consumed_at = now() WHERE id = $1', [
      challenge.id,
    ]);
    return challenge.id;
  }

  // -------------------------------------------------------------- firebase

  /**
   * Sign in with what Firebase proved (ADR-0030): a phone it sent a code to,
   * an email whose link was opened, or a Google account's verified email.
   *
   * Firebase says who somebody is; the school says whether they belong. The
   * person is found among this school's users by that phone or email, and a
   * proof that matches nobody here is refused in the same words as a wrong
   * code, so it cannot be used to ask who attends.
   */
  async signInWithFirebase(tenantSlug: string, idToken: string, device: DeviceInfo): Promise<TokenPair> {
    const project = firebaseProject();
    if (!project) {
      throw new HttpException('Firebase sign-in is not set up.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const tenantId = await this.tenantIdFor(tenantSlug);
    const who = await verifyFirebaseToken(idToken, project);

    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      if (!who) {
        audit({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: 'A Firebase token that did not verify',
        });
        return null;
      }
      const { rows } = await client.query<{ id: string; full_name: string }>(
        `SELECT id, full_name FROM app_user
          WHERE status <> 'disabled'
            AND (($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND email = $2))
          ORDER BY (phone = $1) DESC NULLS LAST
          LIMIT 1`,
        [who.phone, who.email],
      );
      const user = rows[0];
      if (!user) {
        audit({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: `Firebase ${who.provider} proof for ${who.phone ?? who.email}, who is not a user of this school`,
        });
        return null;
      }
      return this.firstProof(client, audit, tenantId, user, 'firebase', device);
    });

    if (!outcome) throw new UnauthorizedException('Sign-in failed.');
    return this.tokensOr401(outcome);
  }

  // -------------------------------------------------------------- password

  async loginWithPassword(
    tenantSlug: string,
    email: string,
    password: string,
    device: DeviceInfo,
  ): Promise<TokenPair> {
    const tenantId = await this.tenantIdFor(tenantSlug);
    const normalised = email.trim().toLowerCase();

    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        full_name: string;
        password_hash: string | null;
        locked_until: Date | null;
        failed_attempts: number;
      }>(
        `SELECT u.id, u.full_name, c.password_hash, c.locked_until, c.failed_attempts
           FROM app_user u
           LEFT JOIN user_credential c ON c.user_id = u.id
          WHERE u.email = $1 AND u.status <> 'disabled'`,
        [normalised],
      );

      const account = rows[0];

      if (!account?.password_hash) {
        // Verify against a hash of nothing, so an unknown address costs the
        // same time as a known one. Skipping this makes response time an
        // account-enumeration oracle.
        await verifyPassword(password, DUMMY_HASH);
        audit({
          action: 'auth.login_failed',
          entityType: 'app_user',
          summary: `No password sign-in available for ${normalised}`,
        });
        return null;
      }

      if (account.locked_until && account.locked_until > new Date()) {
        audit({
          action: 'auth.login_blocked',
          entityType: 'app_user',
          entityId: account.id,
          summary: 'Sign-in attempted while locked',
        });
        return null;
      }

      if (!(await verifyPassword(password, account.password_hash))) {
        const failures = account.failed_attempts + 1;
        await client.query(
          // Every parameter is cast. $2 is used both as a count and inside a
          // comparison, and without the casts Postgres deduces text in one
          // place and integer in the other, then refuses the statement.
          `UPDATE user_credential
              SET failed_attempts = $2::int,
                  locked_until = CASE WHEN $2::int >= $3::int
                                      THEN now() + ($4::int || ' minutes')::interval
                                      ELSE locked_until END
            WHERE user_id = $1`,
          [account.id, failures, PASSWORD_MAX_FAILURES, PASSWORD_LOCK_MINUTES],
        );
        audit({
          action: 'auth.login_failed',
          entityType: 'app_user',
          entityId: account.id,
          summary: `Wrong password (${failures} consecutive)`,
        });
        return null;
      }

      // Raise the cost of an old hash the moment we have the plaintext, which
      // is the only moment we can.
      const rehash = needsRehash(account.password_hash) ? await hashPassword(password) : null;
      await client.query(
        `UPDATE user_credential
            SET failed_attempts = 0, locked_until = NULL,
                password_hash = coalesce($2, password_hash)
          WHERE user_id = $1`,
        [account.id, rehash],
      );

      return this.firstProof(
        client,
        audit,
        tenantId,
        { id: account.id, full_name: account.full_name },
        'password',
        device,
      );
    });

    if (!outcome) throw new UnauthorizedException('Sign-in failed.');
    return this.tokensOr401(outcome);
  }

  // --------------------------------------------------------------- refresh

  /**
   * Rotates: the presented token is revoked and a new one issued.
   *
   * If a token that was already rotated comes back, that is either a replay or
   * a stolen token racing the real client. Either way we cannot tell which
   * holder is legitimate, so every session for that user is revoked and both
   * are made to sign in again. Annoying once, far better than leaving a thief
   * with a valid session.
   *
   * Every token the server cannot honour - unknown, revoked, expired, from
   * another database, not a token at all - gets the same 401 (ADR 0004). A
   * token naming no session here is refused by rolling back a transaction that
   * only read: there is nothing to describe, and auditing it would mean an
   * audit row for a tenant that may not exist in this database (S1-API-28).
   */
  async refresh(presented: string, device: DeviceInfo): Promise<TokenPair> {
    const refused = () => new UnauthorizedException('Sign-in required.');
    const tenantId = presented.split('.')[0];
    // Checked here, because withTenant treats a malformed tenant id as a
    // programming error - which it is everywhere but in a token from outside.
    if (!tenantId || !UUID.test(tenantId)) throw refused();

    const outcome = await this.db.mutateAsTenant({ tenantId }, async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        user_id: string;
        full_name: string;
        revoked_at: Date | null;
        expires_at: Date;
      }>(
        `SELECT s.id, s.user_id, s.revoked_at, s.expires_at, u.full_name
           FROM auth_session s
           JOIN app_user u ON u.id = s.user_id
          WHERE s.refresh_hash = $1
          FOR UPDATE OF s`,
        [hashRefreshToken(presented)],
      );

      const session = rows[0];
      // Thrown rather than returned: the transaction rolls back having only
      // read, instead of committing as a mutation that recorded nothing.
      if (!session) throw refused();

      if (session.revoked_at) {
        await client.query(
          `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'reuse_detected'
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [session.user_id],
        );
        audit({
          action: 'auth.refresh_reused',
          entityType: 'auth_session',
          entityId: session.id,
          summary: 'A revoked refresh token was presented; all sessions revoked',
        });
        return null;
      }

      if (session.expires_at <= new Date()) {
        // A real session at this school, so the refusal can be described.
        audit({
          action: 'auth.refresh_expired',
          entityType: 'auth_session',
          entityId: session.id,
          summary: 'An expired refresh token was presented',
        });
        return null;
      }

      await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'rotated', last_used_at = now()
          WHERE id = $1`,
        [session.id],
      );

      return this.startSession(
        client,
        audit,
        tenantId,
        { id: session.user_id, full_name: session.full_name },
        'otp',
        device,
        'auth.refreshed',
      );
    });

    if (!outcome) throw refused();
    return outcome;
  }

  async logout(tenantId: string, sessionId: string, userId: string): Promise<void> {
    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'logout'
          WHERE id = $1 AND revoked_at IS NULL`,
        [sessionId],
      );
      audit({
        action: 'auth.logged_out',
        entityType: 'auth_session',
        entityId: sessionId,
        summary: 'Signed out',
      });
    });
  }

  /**
   * Signing out inside an operator's session in a school ends the grant
   * (S4-PLT-03). Under the request's own context, so the audit event names
   * both the operator and - when acting as somebody - the user.
   */
  async endImpersonation(tenantId: string, grantId: string, operatorId: string): Promise<void> {
    const context = currentContext();
    await this.db.mutateAsTenant({ ...context, tenantId }, async (client, audit) => {
      const { rows } = await client.query<{ id: string; target_label: string | null }>(
        `UPDATE impersonation_grant
            SET ended_at = now(), ended_reason = 'Signed out.'
          WHERE id = $1 AND operator_user_id = $2 AND ended_at IS NULL
          RETURNING id, target_label`,
        [grantId, operatorId],
      );
      const ended = rows[0];
      audit({
        action: ended?.target_label ? 'support.acting_as_ended' : 'support.session_closed',
        entityType: 'impersonation_grant',
        entityId: grantId,
        summary: ended?.target_label
          ? `${context?.impersonatedBy?.label ?? 'Support'} stopped acting as ${ended.target_label} (signed out)`
          : `${context?.impersonatedBy?.label ?? 'Support'} signed out of this school`,
        after: { ended: rows.length, how: 'signed_out' },
      });
    });
  }

  // ---------------------------------------------------------------- shared

  /** A session, or for the platform team the second factor they owe first (S4-PLT-46). */
  private async firstProof(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    user: { id: string; full_name: string },
    method: 'otp' | 'password' | 'firebase',
    device: DeviceInfo,
  ): Promise<TokenPair | TwoFactorStep> {
    return (await twoFactorGate(client, audit, tenantId, user.id, method)) ?? this.startSession(client, audit, tenantId, user, method, device);
  }

  /** Thrown after the transaction, so the challenge it wrote is committed. */
  private tokensOr401(outcome: TokenPair | TwoFactorStep): TokenPair {
    if ('challenge' in outcome) throw twoFactorNeeded(outcome);
    return outcome;
  }

  private async tenantName(tenantId: string): Promise<string> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ name: string }>('SELECT name FROM tenant');
      return rows[0]?.name ?? 'your school';
    });
  }

  /**
   * Creates the session row and the tokens, inside whatever transaction the
   * caller is already in - so a sign-in either fully happens or does not.
   *
   * Public for the open learning sign-up, which creates the user it signs in
   * within the same transaction (S3-API-09). The tenant is the caller's own
   * transaction's; nothing here can widen it.
   */
  async startSession(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    user: { id: string; full_name: string },
    method: 'otp' | 'password' | 'firebase',
    device: DeviceInfo,
    action = 'auth.signed_in',
  ): Promise<TokenPair> {
    const { branches, roles } = await this.grantsFor(client, user.id);

    // The tenant leads the token so that refresh can find the right school
    // before it has any context to query with.
    const secret = this.tokens.createRefreshToken();
    const refreshToken = `${tenantId}.${secret.token}`;

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO auth_session
         (tenant_id, user_id, refresh_hash, expires_at, method, user_agent, ip, country)
       VALUES ($1, $2, $3, now() + ($4::int || ' days')::interval, $5, $6, $7, $8)
       RETURNING id`,
      [
        tenantId,
        user.id,
        hashRefreshToken(refreshToken),
        REFRESH_TOKEN_DAYS,
        method,
        device.userAgent ?? null,
        device.ip ?? null,
        device.country ?? null,
      ],
    );

    const sessionId = rows[0]?.id as string;

    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      tid: tenantId,
      sid: sessionId,
      name: user.full_name,
      branches,
      roles,
    });

    audit({
      action,
      entityType: 'auth_session',
      entityId: sessionId,
      summary: `Signed in by ${method}`,
    });

    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS };
  }

  /**
   * What this person holds, resolved once at sign-in rather than on every
   * request. A grant with no branch means the whole school.
   *
   * Expired and not-yet-valid grants are excluded here, which is the only place
   * that window is applied - a substitute teacher's access ends when their next
   * token is issued, not when someone remembers to remove the row.
   *
   * Public for acting as a user (S4-PLT-03), whose token carries exactly
   * what that user's own sign-in would.
   */
  async grantsFor(
    client: PoolClient,
    userId: string,
  ): Promise<{ branches: '*' | string[]; roles: string[] }> {
    const { rows } = await client.query<{ branch_id: string | null; key: string }>(
      `SELECT DISTINCT g.branch_id, r.key
         FROM role_grant g
         JOIN role r ON r.id = g.role_id
        WHERE g.user_id = $1
          AND g.valid_from <= now()
          AND (g.valid_until IS NULL OR g.valid_until > now())`,
      [userId],
    );

    const roles = [...new Set(rows.map((r) => r.key))];
    const branches = rows.some((r) => r.branch_id === null)
      ? '*'
      : [...new Set(rows.map((r) => r.branch_id as string))];

    return { branches, roles };
  }

  /**
   * A signed-in person changes their own password (S4-API-66).
   *
   * The current one is asked for, so a token left on a shared computer is not
   * enough to take the login over. Wrong guesses count towards the same lock
   * as signing in, so this is no cheaper a place to guess. A login with no
   * password yet - phone code or Google - may set its first without one.
   *
   * Every other session of theirs ends: whoever else is signed in may be why
   * it is being changed. The session asking stays signed in.
   */
  async changePassword(input: {
    userId: string;
    sessionId: string;
    current: string | undefined;
    next: string;
  }): Promise<void> {
    const refuse = (code: string, message: string) =>
      new UnprocessableEntityException({ statusCode: 422, error: 'Unprocessable Entity', code, message });

    if (input.next.length < PASSWORD_MIN_LENGTH) {
      throw refuse('too_short', `A password needs at least ${PASSWORD_MIN_LENGTH} characters.`);
    }
    if (input.current !== undefined && input.next === input.current) {
      throw refuse('same', 'The new password is the one you have now. Choose a different one.');
    }
    // Hashed before the transaction opens, so no lock waits on scrypt.
    const nextHash = await hashPassword(input.next);

    const outcome = await this.db.mutate(async (client, audit) => {
      // A disabled login's token may outlive the disabling by minutes; it
      // changes nothing in them. Thrown, so nothing is written.
      const { rows: me } = await client.query<{ status: string }>('SELECT status FROM app_user WHERE id = $1', [
        input.userId,
      ]);
      if (!me[0] || me[0].status === 'disabled') throw new UnauthorizedException('Sign-in required.');

      const { rows } = await client.query<{
        password_hash: string;
        failed_attempts: number;
        locked_until: Date | null;
      }>('SELECT password_hash, failed_attempts, locked_until FROM user_credential WHERE user_id = $1 FOR UPDATE', [
        input.userId,
      ]);
      const credential = rows[0];

      if (credential) {
        if (credential.locked_until && credential.locked_until > new Date()) {
          audit({
            action: 'auth.password_change_failed',
            entityType: 'app_user',
            entityId: input.userId,
            summary: 'Password change attempted while locked',
          });
          return 'locked' as const;
        }
        const right = input.current !== undefined && (await verifyPassword(input.current, credential.password_hash));
        if (!right) {
          const failures = credential.failed_attempts + 1;
          await client.query(
            `UPDATE user_credential
                SET failed_attempts = $2::int,
                    locked_until = CASE WHEN $2::int >= $3::int
                                        THEN now() + ($4::int || ' minutes')::interval
                                        ELSE locked_until END
              WHERE user_id = $1`,
            [input.userId, failures, PASSWORD_MAX_FAILURES, PASSWORD_LOCK_MINUTES],
          );
          audit({
            action: 'auth.password_change_failed',
            entityType: 'app_user',
            entityId: input.userId,
            summary: `Wrong current password (${failures} consecutive)`,
          });
          return 'wrong_current' as const;
        }
      }

      await client.query(
        `INSERT INTO user_credential (user_id, tenant_id, password_hash)
         VALUES ($1, app_current_tenant_id(), $2)
         ON CONFLICT (user_id) DO UPDATE
            SET password_hash = excluded.password_hash, failed_attempts = 0, locked_until = NULL`,
        [input.userId, nextHash],
      );
      audit({
        action: credential ? 'auth.password_changed' : 'auth.password_set',
        entityType: 'app_user',
        entityId: input.userId,
        summary: credential ? 'Changed their own password' : 'Set a first password',
      });
      const ended = await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'password_changed'
          WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [input.userId, input.sessionId],
      );
      audit({
        action: 'auth.sessions_revoked',
        entityType: 'app_user',
        entityId: input.userId,
        summary: `Password changed; ${ended.rowCount ?? 0} other session(s) ended`,
      });
      return 'changed' as const;
    });

    if (outcome === 'wrong_current') throw refuse('wrong_current', 'That is not your current password.');
    if (outcome === 'locked') {
      throw refuse('wrong_current', `Too many wrong passwords. Try again in ${PASSWORD_LOCK_MINUTES} minutes.`);
    }
  }

  /** Used by seeding and by administrators setting a staff password. */
  async setPassword(tenantId: string, userId: string, password: string): Promise<void> {
    const hash = await hashPassword(password);
    await this.db.mutateAsTenant({ tenantId, userId }, async (client, audit) => {
      await client.query(
        `INSERT INTO user_credential (user_id, tenant_id, password_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE
            SET password_hash = excluded.password_hash,
                failed_attempts = 0, locked_until = NULL`,
        [userId, tenantId, hash],
      );
      // Any session opened with the old password is no longer trustworthy.
      await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'password_changed'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      audit({
        action: 'auth.password_set',
        entityType: 'app_user',
        entityId: userId,
        summary: 'Password set; existing sessions revoked',
      });
    });
  }

  verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    return this.tokens.verifyAccessToken(token);
  }
}

export interface DeviceInfo {
  readonly userAgent?: string | undefined;
  readonly ip?: string | undefined;
  /** The viewer's country as the CDN in front of the API says it (S4-PLT-46). */
  readonly country?: string | undefined;
}
