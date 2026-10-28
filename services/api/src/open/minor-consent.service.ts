import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AuthService } from '../auth/auth.service';
import type { DeviceInfo, TokenPair } from '../auth/auth.service';
import { generateOtpCode } from '../auth/otp';
import { hashPassword, verifyPassword } from '../auth/password';
import type { AuditRecorder } from '../database/audit';
import { UnauditedMutationError } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentRequestId } from '../observability/request-context';
import { maskPhone } from './age';
import { ConsentNotifier, marketplaceOrigin } from './consent-notifier';
import type { ConsentMessage } from './consent-notifier';
import { OpenTenant } from './open-tenant';
import type {
  ApproveMinorConsentDto,
  ConsentCodeSentDto,
  MinorConsentDecisionDto,
  MinorConsentRequestDto,
  MinorConsentState,
  MyParentalConsentDto,
  WithdrawMinorConsentDto,
  WithdrawalCodeRequestDto,
} from './open.dto';

/** How long a parent has to answer before the request and the account are deleted (owner default). */
export const DEFAULT_CONSENT_DAYS = 7;
/** A code texted to a parent: long enough to open the link from the SMS, short enough to be worthless later. */
export const CONSENT_CODE_TTL_SECONDS = 900;
/** Per code. The fifth wrong guess burns it. */
export const CONSENT_CODE_MAX_ATTEMPTS = 5;
/** Codes one request may ever cost, so guesses on one request are bounded at 25 in a million. */
export const CONSENT_CODES_PER_REQUEST = 5;
/** Codes one parent's phone may be sent, across every request, in the window. */
export const CONSENT_CODES_PER_PARENT = 3;
export const CONSENT_CODE_WINDOW_MINUTES = 15;
/** Requests that may name one parent's phone in a day, so a phone number is not a way to spam a stranger. */
export const CONSENT_REQUESTS_PER_PARENT_PER_DAY = 3;

const PENDING_PRESET = 'open_minor_pending';
const CONSENTED_PRESET = 'open_minor';

/** The days a request lives, from OPEN_MINOR_CONSENT_DAYS; 1 to 14, 7 when unset. */
export function consentDays(): number {
  const raw = Number(process.env['OPEN_MINOR_CONSENT_DAYS'] ?? DEFAULT_CONSENT_DAYS);
  if (!Number.isInteger(raw)) return DEFAULT_CONSENT_DAYS;
  return Math.min(14, Math.max(1, raw));
}

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

interface RequestRow {
  id: string;
  branch_id: string;
  learner_user_id: string;
  first_name: string;
  birth_year: number;
  learner_phone: string;
  parent_phone: string;
  status: 'pending' | 'approved';
  expires_at: Date;
  codes_sent: number;
}

const REQUEST_COLUMNS = `id, branch_id, learner_user_id, first_name, birth_year, learner_phone,
       parent_phone, status, expires_at, codes_sent`;

const tooMany = (what: string): HttpException =>
  new HttpException(what, HttpStatus.TOO_MANY_REQUESTS);

/**
 * A learner aged 13 to 17 who signed up themselves, and the parent who
 * consents for them (S4-API-15, ADR-0020 section 4).
 *
 * The platform is the data fiduciary here (ADR-0018 point 4), so the platform
 * collects verifiable parental consent (DPDP s.9). Verifiable means the code:
 * the link reaches whoever the SMS is forwarded to, the code proves the phone.
 *
 * What a learner may do is the preset they hold - open_minor_pending until a
 * parent approves, open_minor after, back to pending on withdrawal - so this
 * service swaps rows on role_grant and never answers "may they" itself.
 *
 * Audit events here name ids, never a phone or a name: a declined or lapsed
 * request deletes everything but its audit stub, and a stub that quoted the
 * child's phone would be the very data the deletion was for.
 */
@Injectable()
export class MinorConsentService {
  private readonly logger = new Logger(MinorConsentService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly open: OpenTenant,
    private readonly notifier: ConsentNotifier,
  ) {}

  // ------------------------------------------------------------ sign-up

  /**
   * Inside the sign-up's own transaction, once its code is spent: the
   * learner's account, the browse-only preset, the request and the parent's
   * first code. Returns the session and the message to send after COMMIT.
   *
   * The one-time code was the learner's; nothing here is sent until the
   * transaction that wrote the request has committed, so a parent is never
   * texted about a request that rolled back.
   */
  async createInSignup(
    client: PoolClient,
    audit: AuditRecorder,
    args: {
      tenantId: string;
      branchId: string;
      firstName: string;
      birthYear: number;
      learnerPhone: string;
      parentPhone: string;
      origin: string;
      device: DeviceInfo;
    },
  ): Promise<{ tokens: TokenPair; message: ConsentMessage }> {
    const recent = await client.query<{ count: string }>(
      `SELECT count(*) FROM open_minor_consent_request
        WHERE parent_phone = $1 AND created_at > now() - interval '1 day'`,
      [args.parentPhone],
    );
    if (Number(recent.rows[0]?.count ?? 0) >= CONSENT_REQUESTS_PER_PARENT_PER_DAY) {
      throw tooMany('That parent’s phone has had enough requests today. Try again tomorrow.');
    }
    await this.parentWindowOpen(client, args.parentPhone);

    const user = await client.query<{ id: string; full_name: string }>(
      `INSERT INTO app_user (tenant_id, full_name, phone, status, last_login_at)
       VALUES ($1, $2, $3, 'active', now())
       RETURNING id, full_name`,
      [args.tenantId, args.firstName, args.learnerPhone],
    );
    const learner = user.rows[0] as { id: string; full_name: string };
    audit({
      action: 'app_user.created',
      entityType: 'app_user',
      entityId: learner.id,
      summary: 'A learner under 18 signed up to open learning; browse only until a parent approves',
    });

    await this.grantPreset(client, args.tenantId, learner.id, PENDING_PRESET);
    audit({
      action: 'role_grant.created',
      entityType: 'app_user',
      entityId: learner.id,
      summary: `Preset ${PENDING_PRESET} granted at sign-up`,
      after: { preset: PENDING_PRESET },
    });

    const token = randomBytes(32).toString('base64url');
    const request = await client.query<{ id: string }>(
      `INSERT INTO open_minor_consent_request
         (tenant_id, branch_id, learner_user_id, first_name, birth_year, learner_phone,
          parent_phone, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9::int || ' days')::interval)
       RETURNING id`,
      [
        args.tenantId,
        args.branchId,
        learner.id,
        args.firstName,
        args.birthYear,
        args.learnerPhone,
        args.parentPhone,
        hashToken(token),
        consentDays(),
      ],
    );
    const requestId = request.rows[0]?.id as string;
    audit({
      action: 'open_minor_consent.requested',
      entityType: 'open_minor_consent_request',
      entityId: requestId,
      branchId: args.branchId,
      summary: `A parent's consent was asked for, by SMS; it lapses in ${consentDays()} days`,
      after: { learnerUserId: learner.id, method: 'sms_otp' },
    });

    const code = await this.issueCode(client, audit, {
      tenantId: args.tenantId,
      requestId,
      parentPhone: args.parentPhone,
      use: 'decide',
    });

    const tokens = await this.auth.startSession(
      client,
      audit,
      args.tenantId,
      learner,
      'otp',
      args.device,
    );

    return {
      tokens,
      message: {
        phone: args.parentPhone,
        kind: 'request',
        code,
        firstName: args.firstName,
        link: `${args.origin}/consent/${token}`,
        expiresInSeconds: CONSENT_CODE_TTL_SECONDS,
      },
    };
  }

  /** Where a learner's consent stands, by their account. */
  async stateOf(client: PoolClient, userId: string): Promise<MinorConsentState> {
    const { rows } = await client.query<{ status: 'pending' | 'approved' }>(
      'SELECT status FROM open_minor_consent_request WHERE learner_user_id = $1',
      [userId],
    );
    return rows[0]?.status ?? 'not_needed';
  }

  /** After COMMIT. A failure is logged, not thrown: the learner can ask again. */
  async deliver(message: ConsentMessage): Promise<boolean> {
    try {
      await this.notifier.send(message);
      return true;
    } catch (error) {
      this.logger.error(`Consent SMS (${message.kind}) not sent: ${(error as Error).message}`);
      return false;
    }
  }

  // --------------------------------------------------- the parent's page

  /** What the consent page shows. Unknown, decided and lapsed are one answer. */
  async view(token: string): Promise<MinorConsentRequestDto> {
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const request = await this.pendingByToken(client, token, false);
      if (!request) throw new NotFoundException('This consent link is not valid any more.');
      const text = await this.currentText(client);
      if (!text) throw new ServiceUnavailableException('No consent text is published.');
      return {
        firstName: request.first_name,
        yearOfBirth: request.birth_year,
        learnerPhone: maskPhone(request.learner_phone),
        parentPhone: maskPhone(request.parent_phone),
        expiresAt: request.expires_at.toISOString(),
        consentText: {
          purpose: 'minor_self_signup',
          version: text.version,
          body: text.body,
          publishedAt: text.published_at.toISOString(),
        },
      };
    });
  }

  /** A fresh code to the parent's phone - never to a phone the caller names. */
  async resendCode(token: string, device: DeviceInfo): Promise<ConsentCodeSentDto> {
    const { tenantId } = await this.open.ids();
    const message = await this.db.mutateAsTenant(this.parentContext(tenantId, device), async (client, audit) => {
      const request = await this.pendingByToken(client, token, true);
      if (!request) throw new NotFoundException('This consent link is not valid any more.');
      const origin = marketplaceOrigin();
      if (!origin) throw new ServiceUnavailableException('Consent links cannot be sent right now.');
      const code = await this.issueCode(client, audit, {
        tenantId,
        requestId: request.id,
        parentPhone: request.parent_phone,
        use: 'decide',
        sentSoFar: request.codes_sent,
      });
      return {
        phone: request.parent_phone,
        kind: 'request' as const,
        code,
        firstName: request.first_name,
        expiresInSeconds: CONSENT_CODE_TTL_SECONDS,
      };
    });
    if (!(await this.deliver(message))) {
      throw new ServiceUnavailableException('The code could not be sent. Try again shortly.');
    }
    return { accepted: true, expiresInSeconds: CONSENT_CODE_TTL_SECONDS };
  }

  /**
   * The parent's yes. The code first, then the text version, then the
   * evidence and the preset swap, all in one transaction with their audit.
   *
   * A wrong code is committed as a spent attempt and answered 401 after the
   * transaction, so guesses are counted even though the answer is a refusal.
   */
  async approve(
    token: string,
    body: ApproveMinorConsentDto,
    device: DeviceInfo,
  ): Promise<MinorConsentDecisionDto> {
    const { tenantId } = await this.open.ids();
    const outcome = await this.db.mutateAsTenant(
      this.parentContext(tenantId, device),
      async (client, audit) => {
        const request = await this.pendingByToken(client, token, true);
        if (!request) throw new NotFoundException('This consent link is not valid any more.');

        const text = await this.currentText(client);
        if (!text) throw new ServiceUnavailableException('No consent text is published.');
        // Before the code is spent: a stale page should not cost the parent a code.
        if (text.version !== body.consent.textVersion) {
          throw new ConflictException(
            `Consent was given to version ${body.consent.textVersion}, and the current text is ` +
              `${text.version}. Show the current text and ask again.`,
          );
        }

        if (!(await this.spendCode(client, audit, request, 'decide', body.code))) return 'wrong_code';

        const label = body.parentName.trim();
        const evidence = await client.query<{ id: string }>(
          `INSERT INTO open_minor_consent
             (tenant_id, branch_id, request_ref, learner_user_ref, learner_first_name,
              learner_birth_year, parent_phone, given_by_label, method, consent_text_id, ip, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'sms_otp', $9, $10, $11)
           RETURNING id`,
          [
            tenantId,
            request.branch_id,
            request.id,
            request.learner_user_id,
            request.first_name,
            request.birth_year,
            request.parent_phone,
            label,
            text.id,
            device.ip ?? null,
            device.userAgent ?? null,
          ],
        );
        const evidenceId = evidence.rows[0]?.id as string;

        await client.query(
          `UPDATE open_minor_consent_request SET status = 'approved' WHERE id = $1`,
          [request.id],
        );
        await this.swapPreset(client, tenantId, request.learner_user_id, PENDING_PRESET, CONSENTED_PRESET);

        audit({
          action: 'open_minor_consent.approved',
          entityType: 'open_minor_consent',
          entityId: evidenceId,
          branchId: request.branch_id,
          summary: `A parent approved by SMS code, to text ${text.version}`,
          after: {
            requestId: request.id,
            learnerUserId: request.learner_user_id,
            textVersion: text.version,
            method: 'sms_otp',
          },
        });
        audit({
          action: 'role_grant.created',
          entityType: 'app_user',
          entityId: request.learner_user_id,
          summary: `Preset ${PENDING_PRESET} swapped for ${CONSENTED_PRESET} on a parent's approval`,
          before: { preset: PENDING_PRESET },
          after: { preset: CONSENTED_PRESET },
        });
        return 'approved';
      },
    );
    if (outcome === 'wrong_code') throw new UnauthorizedException('That code is not valid.');
    return { outcome };
  }

  /** The parent's no: the account and the request go, the audit stub stays. */
  async decline(token: string, code: string, device: DeviceInfo): Promise<MinorConsentDecisionDto> {
    const { tenantId } = await this.open.ids();
    const outcome = await this.db.mutateAsTenant(
      this.parentContext(tenantId, device),
      async (client, audit) => {
        const request = await this.pendingByToken(client, token, true);
        if (!request) throw new NotFoundException('This consent link is not valid any more.');
        if (!(await this.spendCode(client, audit, request, 'decide', code))) return 'wrong_code';
        await this.purge(client, audit, request, 'declined');
        return 'declined';
      },
    );
    if (outcome === 'wrong_code') throw new UnauthorizedException('That code is not valid.');
    return { outcome };
  }

  // ---------------------------------------------------------- withdrawal

  /**
   * A withdrawal code, to the parent's phone. Accepted whatever the phones
   * name - a consent that does not exist and one that does get the same 202,
   * so the endpoint is no way to learn who consented for whom.
   */
  async withdrawalCode(body: WithdrawalCodeRequestDto, device: DeviceInfo): Promise<ConsentCodeSentDto> {
    const { tenantId } = await this.open.ids();
    const found = await this.db.withTenant(tenantId, (client) =>
      this.approvedByPhones(client, body.learnerPhone, body.parentPhone, false),
    );
    if (found) {
      const message = await this.db.mutateAsTenant(
        this.parentContext(tenantId, device),
        async (client, audit) => {
          const request = await this.approvedByPhones(client, body.learnerPhone, body.parentPhone, true);
          if (!request) return null;
          const code = await this.issueCode(client, audit, {
            tenantId,
            requestId: request.id,
            parentPhone: request.parent_phone,
            use: 'withdraw',
            sentSoFar: request.codes_sent,
          });
          return {
            phone: request.parent_phone,
            kind: 'withdraw' as const,
            code,
            firstName: request.first_name,
            expiresInSeconds: CONSENT_CODE_TTL_SECONDS,
          };
        },
      ).catch((error: unknown) => {
        // A request withdrawn between the read and the lock wrote nothing.
        if (error instanceof UnauditedMutationError) return null;
        throw error;
      });
      if (message) await this.deliver(message);
    }
    return { accepted: true, expiresInSeconds: CONSENT_CODE_TTL_SECONDS };
  }

  /**
   * The parent takes it back. The evidence is stamped withdrawn, the learner
   * returns to browse only, and the request is pending again on a new token
   * and a new clock: approved again, or deleted when it lapses.
   *
   * Every way this can be wrong - no such pair of phones, nothing approved, a
   * wrong or spent code - is the same 401.
   */
  async withdraw(body: WithdrawMinorConsentDto, device: DeviceInfo): Promise<void> {
    const { tenantId } = await this.open.ids();
    const outcome = await this.db
      .mutateAsTenant(this.parentContext(tenantId, device), async (client, audit) => {
        const request = await this.approvedByPhones(client, body.learnerPhone, body.parentPhone, true);
        if (!request) return 'wrong_code';
        if (!(await this.spendCode(client, audit, request, 'withdraw', body.code))) return 'wrong_code';

        const reason = body.reason?.trim() || null;
        const stamped = await client.query<{ id: string }>(
          `UPDATE open_minor_consent SET withdrawn_at = now(), withdrawn_reason = $2
            WHERE request_ref = $1 AND withdrawn_at IS NULL
            RETURNING id`,
          [request.id, reason],
        );
        await client.query(
          `UPDATE open_minor_consent_request
              SET status = 'pending', token_hash = $2, codes_sent = 0,
                  expires_at = now() + ($3::int || ' days')::interval
            WHERE id = $1`,
          [request.id, hashToken(randomBytes(32).toString('base64url')), consentDays()],
        );
        await this.swapPreset(client, tenantId, request.learner_user_id, CONSENTED_PRESET, PENDING_PRESET);

        audit({
          action: 'open_minor_consent.withdrawn',
          entityType: 'open_minor_consent',
          entityId: stamped.rows[0]?.id,
          branchId: request.branch_id,
          reason: reason ?? undefined,
          summary: `A parent withdrew consent by SMS code; browse only, and deleted in ${consentDays()} days unless approved again`,
          after: { requestId: request.id, learnerUserId: request.learner_user_id },
        });
        audit({
          action: 'role_grant.revoked',
          entityType: 'app_user',
          entityId: request.learner_user_id,
          summary: `Preset ${CONSENTED_PRESET} swapped back for ${PENDING_PRESET} on withdrawal`,
          before: { preset: CONSENTED_PRESET },
          after: { preset: PENDING_PRESET },
        });
        return 'withdrawn';
      })
      .catch((error: unknown) => {
        // Nothing matched and nothing was written: the same answer as a wrong code.
        if (error instanceof UnauditedMutationError) return 'wrong_code' as const;
        throw error;
      });
    if (outcome === 'wrong_code') throw new UnauthorizedException('That code is not valid.');
  }

  // ---------------------------------------------------- the learner's side

  /** Where the signed-in learner's consent stands. */
  async mine(userId: string): Promise<MyParentalConsentDto> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<RequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM open_minor_consent_request WHERE learner_user_id = $1`,
        [userId],
      );
      const request = rows[0];
      if (!request) return { status: 'not_needed', parentPhone: null, expiresAt: null };
      return {
        status: request.status,
        parentPhone: maskPhone(request.parent_phone),
        expiresAt: request.status === 'pending' ? request.expires_at.toISOString() : null,
      };
    });
  }

  /**
   * A learner waiting on a parent asks for the SMS again: a lost message, or a
   * withdrawal they want reconsidered. The link's token is stored only as a
   * hash, so a reminder is a new token - the old link stops working.
   */
  async remind(userId: string): Promise<ConsentCodeSentDto> {
    const origin = marketplaceOrigin();
    if (!origin) throw new ServiceUnavailableException('Consent links cannot be sent right now.');
    const message = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<RequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM open_minor_consent_request
          WHERE learner_user_id = $1 AND status = 'pending' AND expires_at > now()
          FOR UPDATE`,
        [userId],
      );
      const request = rows[0];
      if (!request) throw new ForbiddenException('There is no consent request waiting on a parent.');
      const token = randomBytes(32).toString('base64url');
      await client.query('UPDATE open_minor_consent_request SET token_hash = $2 WHERE id = $1', [
        request.id,
        hashToken(token),
      ]);
      const code = await this.issueCode(client, audit, {
        tenantId: (await this.open.ids()).tenantId,
        requestId: request.id,
        parentPhone: request.parent_phone,
        use: 'decide',
        sentSoFar: request.codes_sent,
      });
      return {
        phone: request.parent_phone,
        kind: 'request' as const,
        code,
        firstName: request.first_name,
        link: `${origin}/consent/${token}`,
        expiresInSeconds: CONSENT_CODE_TTL_SECONDS,
      };
    });
    if (!(await this.deliver(message))) {
      throw new ServiceUnavailableException('The message could not be sent. Try again shortly.');
    }
    return { accepted: true, expiresInSeconds: CONSENT_CODE_TTL_SECONDS };
  }

  // ------------------------------------------------------------- expiry

  /**
   * Deletes every request a parent did not answer in time, with its account,
   * one transaction per request so one failure holds up nobody else. Returns
   * how many went.
   */
  async purgeExpired(): Promise<number> {
    const { tenantId } = await this.open.ids();
    const due = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM open_minor_consent_request
          WHERE status = 'pending' AND expires_at <= now()
          ORDER BY expires_at LIMIT 500`,
      );
      return rows.map((r) => r.id);
    });

    let purged = 0;
    for (const id of due) {
      try {
        await this.db.mutateAsTenant(
          { tenantId, actorLabel: 'Consent expiry', requestId: currentRequestId() },
          async (client, audit) => {
            const { rows } = await client.query<RequestRow>(
              `SELECT ${REQUEST_COLUMNS} FROM open_minor_consent_request
                WHERE id = $1 AND status = 'pending' AND expires_at <= now()
                FOR UPDATE SKIP LOCKED`,
              [id],
            );
            if (rows[0]) await this.purge(client, audit, rows[0], 'expired');
          },
        );
        purged += 1;
      } catch (error) {
        // Approved, answered or taken by another sweep in between: nothing written.
        if (error instanceof UnauditedMutationError) continue;
        this.logger.error(`Consent request ${id} could not be purged: ${(error as Error).message}`);
      }
    }
    return purged;
  }

  // ------------------------------------------------------------ internals

  private parentContext(tenantId: string, device: DeviceInfo) {
    return {
      tenantId,
      actorLabel: 'Parent, by SMS code',
      ip: device.ip,
      requestId: currentRequestId(),
    };
  }

  private async pendingByToken(
    client: PoolClient,
    token: string,
    lock: boolean,
  ): Promise<RequestRow | undefined> {
    const { rows } = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM open_minor_consent_request
        WHERE token_hash = $1 AND status = 'pending' AND expires_at > now()
        ${lock ? 'FOR UPDATE' : ''}`,
      [hashToken(token)],
    );
    return rows[0];
  }

  private async approvedByPhones(
    client: PoolClient,
    learnerPhone: string,
    parentPhone: string,
    lock: boolean,
  ): Promise<RequestRow | undefined> {
    const { rows } = await client.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM open_minor_consent_request
        WHERE learner_phone = $1 AND parent_phone = $2 AND status = 'approved'
        ${lock ? 'FOR UPDATE' : ''}`,
      [learnerPhone, parentPhone],
    );
    return rows[0];
  }

  private async currentText(
    client: PoolClient,
  ): Promise<{ id: string; version: string; body: string; published_at: Date } | undefined> {
    const { rows } = await client.query<{ id: string; version: string; body: string; published_at: Date }>(
      `SELECT id, version, body, published_at FROM consent_text
        WHERE purpose = 'minor_self_signup' AND published_at <= now()
        ORDER BY published_at DESC, created_at DESC LIMIT 1`,
    );
    return rows[0];
  }

  /** Throws 429 when this parent's phone has been sent its share of codes lately. */
  private async parentWindowOpen(client: PoolClient, parentPhone: string): Promise<void> {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM open_minor_consent_code
        WHERE parent_phone = $1 AND created_at > now() - ($2::int || ' minutes')::interval`,
      [parentPhone, CONSENT_CODE_WINDOW_MINUTES],
    );
    if (Number(rows[0]?.count ?? 0) >= CONSENT_CODES_PER_PARENT) {
      throw tooMany('Too many codes sent to that phone. Try again shortly.');
    }
  }

  /** A new code for a request, within both limits. Returns the code to send. */
  private async issueCode(
    client: PoolClient,
    audit: AuditRecorder,
    args: {
      tenantId: string;
      requestId: string;
      parentPhone: string;
      use: 'decide' | 'withdraw';
      sentSoFar?: number;
    },
  ): Promise<string> {
    if ((args.sentSoFar ?? 0) >= CONSENT_CODES_PER_REQUEST) {
      throw tooMany('Too many codes for this request.');
    }
    await this.parentWindowOpen(client, args.parentPhone);

    const code = generateOtpCode();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO open_minor_consent_code
         (tenant_id, request_id, parent_phone, use, code_hash, max_attempts, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + ($7::int || ' seconds')::interval)
       RETURNING id`,
      [
        args.tenantId,
        args.requestId,
        args.parentPhone,
        args.use,
        await hashPassword(code),
        CONSENT_CODE_MAX_ATTEMPTS,
        CONSENT_CODE_TTL_SECONDS,
      ],
    );
    await client.query(
      'UPDATE open_minor_consent_request SET codes_sent = codes_sent + 1 WHERE id = $1',
      [args.requestId],
    );
    audit({
      action: 'open_minor_consent.code_sent',
      entityType: 'open_minor_consent_request',
      entityId: args.requestId,
      summary: `A ${args.use} code was texted to the parent`,
      after: { codeId: inserted.rows[0]?.id, use: args.use },
    });
    return code;
  }

  /**
   * Spends the request's newest live code of this use, if the guess is right.
   *
   * The attempt is counted before the comparison, as sign-in does, so a
   * client that drops the connection mid-check does not get a free guess; the
   * fifth wrong one burns the code. Only the newest code is live: sending a
   * new one retires the old.
   */
  private async spendCode(
    client: PoolClient,
    audit: AuditRecorder,
    request: RequestRow,
    use: 'decide' | 'withdraw',
    code: string,
  ): Promise<boolean> {
    const { rows } = await client.query<{ id: string; code_hash: string; max_attempts: number; live: boolean }>(
      `SELECT id, code_hash, max_attempts,
              (consumed_at IS NULL AND expires_at > now()) AS live
         FROM open_minor_consent_code
        WHERE request_id = $1 AND use = $2
        ORDER BY created_at DESC, id DESC LIMIT 1
        FOR UPDATE`,
      [request.id, use],
    );
    const current = rows[0];
    if (!current?.live) {
      audit({
        action: 'open_minor_consent.code_failed',
        entityType: 'open_minor_consent_request',
        entityId: request.id,
        branchId: request.branch_id,
        summary: `No live ${use} code for this request`,
      });
      return false;
    }

    const bumped = await client.query<{ attempts: number }>(
      'UPDATE open_minor_consent_code SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts',
      [current.id],
    );
    const attempts = bumped.rows[0]?.attempts ?? current.max_attempts;

    if (!(await verifyPassword(code, current.code_hash))) {
      if (attempts >= current.max_attempts) {
        await client.query('UPDATE open_minor_consent_code SET consumed_at = now() WHERE id = $1', [
          current.id,
        ]);
      }
      audit({
        action: 'open_minor_consent.code_failed',
        entityType: 'open_minor_consent_request',
        entityId: request.id,
        branchId: request.branch_id,
        summary: `Wrong ${use} code (attempt ${attempts} of ${current.max_attempts})`,
      });
      return false;
    }

    await client.query('UPDATE open_minor_consent_code SET consumed_at = now() WHERE id = $1', [
      current.id,
    ]);
    return true;
  }

  /**
   * Everything but the audit stub: the request and its codes, and the
   * learner's account with its grants and sessions (both cascade from it).
   * Evidence of an earlier, since-withdrawn approval stays: it is the proof
   * that what was processed in between was processed with consent.
   */
  private async purge(
    client: PoolClient,
    audit: AuditRecorder,
    request: RequestRow,
    why: 'declined' | 'expired',
  ): Promise<void> {
    await client.query('DELETE FROM open_minor_consent_request WHERE id = $1', [request.id]);
    await client.query('DELETE FROM app_user WHERE id = $1', [request.learner_user_id]);
    audit({
      action: 'open_minor_consent.purged',
      entityType: 'open_minor_consent_request',
      entityId: request.id,
      branchId: request.branch_id,
      summary:
        why === 'declined'
          ? 'A parent declined; the learner’s account and request were deleted'
          : 'No parent answered in time; the learner’s account and request were deleted',
      after: { outcome: why, learnerUserId: request.learner_user_id },
    });
  }

  private async grantPreset(
    client: PoolClient,
    tenantId: string,
    userId: string,
    preset: string,
  ): Promise<void> {
    const { rowCount } = await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id)
       SELECT $1, $2, r.id FROM role r WHERE r.key = $3 AND r.is_system
       ON CONFLICT DO NOTHING`,
      [tenantId, userId, preset],
    );
    if (!rowCount) {
      const held = await client.query(
        `SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
          WHERE g.user_id = $1 AND r.key = $2`,
        [userId, preset],
      );
      // Missing preset rather than already held: migration 0165 has not run.
      if (!held.rowCount) throw new Error(`The ${preset} preset is missing from the open tenant.`);
    }
  }

  private async swapPreset(
    client: PoolClient,
    tenantId: string,
    userId: string,
    from: string,
    to: string,
  ): Promise<void> {
    await client.query(
      `DELETE FROM role_grant g USING role r
        WHERE g.role_id = r.id AND g.user_id = $1 AND r.key = $2`,
      [userId, from],
    );
    await this.grantPreset(client, tenantId, userId, to);
  }
}
