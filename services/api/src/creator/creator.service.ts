import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AuthService } from '../auth/auth.service';
import type { DeviceInfo } from '../auth/auth.service';
import { FirebaseVerifier } from '../auth/firebase';
import type { FirebaseIdentity } from '../auth/firebase';
import { writeAuditEvents } from '../database/audit';
import type { AuditEvent } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import type { RequestContext } from '../database/tenant-context';
import { currentContext } from '../database/tenant-context';
import { commissionRulesFor } from '../network/commission-rules';
import type { CreatorCommission } from '../network/commission-rates.dto';
import { currentRequestId } from '../observability/request-context';
import { resolveCommission } from '../payments/commission-rule';
import { OPEN_TENANT_SLUG, OpenTenant } from '../open/open-tenant';
import {
  firebaseOff,
  firebaseTokenRefused,
  noMarketAccount,
  recordFirebaseProof,
  unlessTaken,
} from '../open/firebase-proof';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import { gstStateName, gstinProblem, normaliseGstin } from '../tax/gstin';
import { TURNOVER_DECLARATION_TEXT, TURNOVER_DECLARATION_VERSION } from './creator.dto';
import type {
  CreatorGstDto,
  CreatorProfileDto,
  CreatorSignInDto,
  CreatorSignInResultDto,
  CreatorSignupDto,
  CreatorSignupResultDto,
  MarketAccount,
  MarketFirebaseSignInDto,
  MarketFirebaseSignInResultDto,
  SetCreatorGstDto,
  UpdateCreatorProfileDto,
} from './creator.dto';

/** The creator's one campus. The schema wants a branch on every row. */
const STUDIO_BRANCH = 'STUDIO';

/** The account a marketplace sign-in lands in: the preferred one if the phone holds it, else the other. */
export function pickAccount(
  prefer: MarketAccount,
  hasCreator: boolean,
  hasLearner: boolean,
): MarketAccount | null {
  const order: MarketAccount[] = prefer === 'creator' ? ['creator', 'learner'] : ['learner', 'creator'];
  return order.find((a) => (a === 'creator' ? hasCreator : hasLearner)) ?? null;
}

/**
 * Independent creators: a teacher with no school, selling courses (S4-API-13,
 * ADR-0020 section 2).
 *
 * Each creator is a tenant of kind creator, so row level security - not this
 * file - keeps creator A from creator B, and both from every school and from
 * the open tenant.
 *
 * The code is asked for in the open learning tenant, because before sign-up
 * there is no creator tenant to hold a challenge. The sign-up is then one
 * transaction that crosses exactly once: it spends the code in the open
 * tenant, asks app_open_creator_tenant (0157) for the creator's tenant - which
 * checks that a code for this phone was spent in this very transaction - and
 * then switches the transaction's tenant to the creator's, where everything
 * else is written by campus_os_app under that tenant's own policies. Each
 * tenant's audit is written while the transaction is in that tenant, so the
 * open tenant records that a code was spent and the creator's tenant records
 * what was made. If any write fails, none of it happened.
 */
@Injectable()
export class CreatorService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly open: OpenTenant,
    private readonly files: FileStore,
    private readonly firebase: FirebaseVerifier,
  ) {}

  /** Sends a code, through the open tenant's challenge table and limits. */
  requestCode(phone: string): Promise<void> {
    return this.auth.requestOtp(OPEN_TENANT_SLUG, phone);
  }

  /**
   * A correct code opens the creator's tenant, with the creator's account,
   * the preset and the profile, and signs them in to it.
   *
   * Safe to replay. The code is single use, so the same request again is a
   * wrong code. A fresh code for a phone that already has a creator tenant
   * signs in to it and writes nothing but the session: the door returns the
   * tenant it made, and the profile it holds is not rewritten.
   *
   * A phone that is a member of a school gets a second membership. The two
   * are different tenants and different app_user rows; nothing here reads
   * the school, and nothing in the creator tenant can.
   */
  async signUp(body: CreatorSignupDto, device: DeviceInfo): Promise<CreatorSignupResultDto> {
    const { tenantId: openTenantId } = await this.open.ids();
    const displayName = body.displayName.trim();
    const legalName = body.legalName.trim();
    if (!displayName || !legalName) throw new BadRequestException('Names must not be blank.');
    // Before the code is touched: a token that does not verify leaves it unspent.
    const proof = await this.linkProof(body.firebaseIdToken);

    const openContext: RequestContext = {
      tenantId: openTenantId,
      actorLabel: 'Creator sign-up',
      ip: device.ip,
      requestId: currentRequestId(),
    };

    const outcome = await this.db.withTenant(openTenantId, async (client) => {
      // Before the code is touched, so a mistyped state does not spend it.
      const state = await client.query<{ name: string | null }>('SELECT gst_state_name($1) AS name', [
        body.stateCode,
      ]);
      if (!state.rows[0]?.name) return 'bad_state' as const;

      const openEvents: AuditEvent[] = [];
      const challenge = await this.auth.consumeOtp(
        client,
        (event) => openEvents.push(event),
        body.phone,
        body.code,
      );
      if (!challenge) {
        // The attempt and its failure are kept: committed, as a sign-in's are.
        await writeAuditEvents(client, openContext, openEvents);
        return null;
      }

      const door = await client.query<{ opened_tenant_id: string; created: boolean }>(
        'SELECT opened_tenant_id, created FROM app_open_creator_tenant($1, $2, $3)',
        [body.phone, displayName, body.stateCode],
      );
      const opened = door.rows[0];
      if (!opened?.opened_tenant_id) throw new Error('app_open_creator_tenant returned no tenant.');
      const creatorTenantId = opened.opened_tenant_id;

      openEvents.push({
        action: 'auth.otp_spent',
        entityType: 'otp_challenge',
        entityId: challenge,
        summary: `Code for ${body.phone} spent on a creator sign-up`,
      });
      if (proof) await recordFirebaseProof(client, openTenantId, proof, 'link');
      await writeAuditEvents(client, openContext, openEvents);

      // From here on the transaction is the creator's tenant, and only it.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', creatorTenantId]);

      const creatorEvents: AuditEvent[] = [];
      const audit = (event: AuditEvent): void => {
        creatorEvents.push(event);
      };

      const user = opened.created
        ? await this.furnish(client, audit, creatorTenantId, body, displayName, legalName)
        : await this.member(client, body.phone);

      if (!user) {
        audit({
          action: 'auth.otp_failed',
          entityType: 'app_user',
          summary: `Correct code for ${body.phone}, whose creator account is disabled`,
        });
        await writeAuditEvents(client, { ...openContext, tenantId: creatorTenantId }, creatorEvents);
        return null;
      }

      const linkedEmail = proof
        ? await this.linkCreatorEmail(client, audit, creatorTenantId, user.id, proof)
        : undefined;
      const tokens = await this.auth.startSession(client, audit, creatorTenantId, user, 'otp', device);
      await writeAuditEvents(
        client,
        {
          tenantId: creatorTenantId,
          userId: user.id,
          actorLabel: user.full_name,
          ip: device.ip,
          requestId: currentRequestId(),
        },
        creatorEvents,
      );

      const slug = await client.query<{ slug: string }>('SELECT slug FROM tenant WHERE id = $1', [
        creatorTenantId,
      ]);
      return {
        ...tokens,
        tenantId: creatorTenantId,
        tenantSlug: slug.rows[0]?.slug as string,
        created: opened.created,
        ...(linkedEmail === undefined ? {} : { linkedEmail }),
      };
    });

    if (outcome === 'bad_state') throw new BadRequestException('stateCode is not a GST state code.');
    if (!outcome) throw new UnauthorizedException('That code is not valid.');
    return outcome;
  }

  /**
   * Signing in on the marketplace (S4-PUB-05). The marketplace asks for its
   * code in the open learning tenant, because it cannot know - and nobody may
   * ask it - which creator tenant a phone holds. The code is spent there, and
   * only then does 0188's lookup say whether this phone has a creator tenant.
   *
   * A phone that holds both accounts gets the one it prefers; a phone that
   * holds one gets that one. Either way the code is spent once. A phone that
   * holds neither gets the same answer as a wrong code, so a correct guess
   * reveals nothing about who teaches.
   *
   * Audit as for sign-up: the open tenant records the spent code, and the
   * tenant signed in to records the session.
   */
  async signIn(body: CreatorSignInDto, device: DeviceInfo): Promise<CreatorSignInResultDto> {
    const { tenantId: openTenantId } = await this.open.ids();
    const prefer: MarketAccount = body.prefer ?? 'creator';
    // Before the code is touched: a token that does not verify leaves it unspent.
    const proof = await this.linkProof(body.firebaseIdToken);
    const openContext: RequestContext = {
      tenantId: openTenantId,
      actorLabel: 'Marketplace sign-in',
      ip: device.ip,
      requestId: currentRequestId(),
    };

    const outcome = await this.db.withTenant(openTenantId, async (client) => {
      const openEvents: AuditEvent[] = [];
      const record = (event: AuditEvent): void => {
        openEvents.push(event);
      };
      const challenge = await this.auth.consumeOtp(client, record, body.phone, body.code);
      if (!challenge) {
        await writeAuditEvents(client, openContext, openEvents);
        return null;
      }
      if (proof) await recordFirebaseProof(client, openTenantId, proof, 'link');

      const lookup = await client.query<{ id: string | null }>(
        'SELECT app_creator_tenant_for_spent_code($1) AS id',
        [body.phone],
      );
      const creatorTenantId = lookup.rows[0]?.id ?? null;
      const learner = await this.member(client, body.phone);
      const account = pickAccount(prefer, creatorTenantId !== null, learner !== null);

      if (!account) {
        record({
          action: 'auth.otp_failed',
          entityType: 'otp_challenge',
          entityId: challenge,
          summary: `Correct code for ${body.phone}, which holds no marketplace account`,
        });
        await writeAuditEvents(client, openContext, openEvents);
        return null;
      }

      if (account === 'learner' && learner) {
        const linkedEmail = proof ? await this.linkEmail(client, record, learner.id, proof) : undefined;
        const tokens = await this.auth.startSession(client, record, openTenantId, learner, 'otp', device);
        await writeAuditEvents(
          client,
          { ...openContext, userId: learner.id, actorLabel: learner.full_name },
          openEvents,
        );
        return {
          ...tokens,
          account,
          tenantId: openTenantId,
          tenantSlug: OPEN_TENANT_SLUG,
          ...(linkedEmail === undefined ? {} : { linkedEmail }),
        };
      }

      const tenantId = creatorTenantId as string;
      record({
        action: 'auth.otp_spent',
        entityType: 'otp_challenge',
        entityId: challenge,
        summary: `Code for ${body.phone} spent on a creator sign-in`,
      });
      await writeAuditEvents(client, openContext, openEvents);

      // From here on the transaction is the creator's tenant, and only it.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
      const creatorEvents: AuditEvent[] = [];
      const audit = (event: AuditEvent): void => {
        creatorEvents.push(event);
      };
      const user = await this.member(client, body.phone);
      if (!user) {
        audit({
          action: 'auth.otp_failed',
          entityType: 'app_user',
          summary: `Correct code for ${body.phone}, whose creator account is disabled`,
        });
        await writeAuditEvents(client, { ...openContext, tenantId }, creatorEvents);
        return null;
      }
      const linkedEmail = proof ? await this.linkCreatorEmail(client, audit, tenantId, user.id, proof) : undefined;
      const tokens = await this.auth.startSession(client, audit, tenantId, user, 'otp', device);
      await writeAuditEvents(
        client,
        { tenantId, userId: user.id, actorLabel: user.full_name, ip: device.ip, requestId: currentRequestId() },
        creatorEvents,
      );
      const slug = await client.query<{ slug: string }>('SELECT slug FROM tenant WHERE id = $1', [tenantId]);
      return {
        ...tokens,
        account,
        tenantId,
        tenantSlug: slug.rows[0]?.slug as string,
        ...(linkedEmail === undefined ? {} : { linkedEmail }),
      };
    });

    if (!outcome) throw new UnauthorizedException('That code is not valid.');
    return outcome;
  }

  // ------------------------------------------------- Google and email (S4-PUB-26)

  /**
   * Signing in on the marketplace with what Firebase proved - a Google
   * account or an opened email link (ADR-0030) - instead of a phone code.
   *
   * As the code sign-in: run in the open learning tenant, which records the
   * proof (0238's firebase_proof) and only then asks for the creator tenant
   * of exactly that email; the account preferred if the email holds both,
   * else the one it holds. `strict` makes only the preferred one count - a
   * sign-up asks that way, so a parent joining as a teacher is not signed in
   * as a parent instead.
   *
   * Unlike a code, a proved email with no account is told so (404,
   * no_account): only the email's owner can hold the proof, so the answer
   * tells nobody anything they did not know. The page then offers sign-up,
   * or a phone code that adds this email to the account the phone holds.
   */
  async signInWithFirebase(body: MarketFirebaseSignInDto, device: DeviceInfo): Promise<MarketFirebaseSignInResultDto> {
    const check = await this.firebase.check(body.idToken);
    if (check.kind === 'off') throw firebaseOff();
    const { tenantId: openTenantId } = await this.open.ids();
    const prefer: MarketAccount = body.prefer ?? 'creator';
    const openContext: RequestContext = {
      tenantId: openTenantId,
      actorLabel: 'Marketplace sign-in',
      ip: device.ip,
      requestId: currentRequestId(),
    };

    if (check.kind === 'invalid' || !check.who.email) {
      await this.db.mutateAsTenant(openContext, (_client, audit) => {
        audit({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: 'A marketplace sign-in with a Firebase token that did not verify, or proved no email',
        });
        return Promise.resolve();
      });
      throw firebaseTokenRefused();
    }
    const who = check.who;
    const email = who.email as string;

    const outcome = await this.db.withTenant(openTenantId, async (client) => {
      const openEvents: AuditEvent[] = [];
      const record = (event: AuditEvent): void => {
        openEvents.push(event);
      };
      await recordFirebaseProof(client, openTenantId, who, 'sign_in');

      const lookup = await client.query<{ id: string | null }>(
        'SELECT app_creator_tenant_for_proved_email($1) AS id',
        [email],
      );
      const creatorTenantId = lookup.rows[0]?.id ?? null;
      const learner = await this.memberByEmail(client, email);
      const account = body.strict
        ? pickAccount(prefer, prefer === 'creator' && creatorTenantId !== null, prefer === 'learner' && learner !== null)
        : pickAccount(prefer, creatorTenantId !== null, learner !== null);

      if (!account) {
        record({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: `Firebase ${who.provider} proof for ${email}, which holds no ${body.strict ? prefer : 'marketplace'} account`,
        });
        await writeAuditEvents(client, openContext, openEvents);
        return null;
      }

      if (account === 'learner' && learner) {
        const tokens = await this.auth.startSession(client, record, openTenantId, learner, 'firebase', device);
        await writeAuditEvents(
          client,
          { ...openContext, userId: learner.id, actorLabel: learner.full_name },
          openEvents,
        );
        return { ...tokens, account, tenantId: openTenantId, tenantSlug: OPEN_TENANT_SLUG, email };
      }

      const tenantId = creatorTenantId as string;
      record({
        action: 'auth.firebase_spent',
        entityType: 'app_user',
        summary: `Firebase ${who.provider} proof for ${email} used on a creator sign-in`,
      });
      await writeAuditEvents(client, openContext, openEvents);

      // From here on the transaction is the creator's tenant, and only it.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
      const creatorEvents: AuditEvent[] = [];
      const audit = (event: AuditEvent): void => {
        creatorEvents.push(event);
      };
      const user = await this.creatorMember(client);
      if (!user) {
        audit({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: `Firebase ${who.provider} proof for ${email}, whose creator account is disabled`,
        });
        await writeAuditEvents(client, { ...openContext, tenantId }, creatorEvents);
        return null;
      }
      const tokens = await this.auth.startSession(client, audit, tenantId, user, 'firebase', device);
      await writeAuditEvents(
        client,
        { tenantId, userId: user.id, actorLabel: user.full_name, ip: device.ip, requestId: currentRequestId() },
        creatorEvents,
      );
      const slug = await client.query<{ slug: string }>('SELECT slug FROM tenant WHERE id = $1', [tenantId]);
      return { ...tokens, account, tenantId, tenantSlug: slug.rows[0]?.slug as string, email };
    });

    if (!outcome) throw noMarketAccount();
    return outcome;
  }

  /** Whether Google and email sign-in are on here. The phone code always is. */
  signInMethods(): { phone: boolean; google: boolean; emailLink: boolean } {
    const on = this.firebase.enabled();
    return { phone: true, google: on, emailLink: on };
  }

  /**
   * The Firebase proof that goes with a phone code, to add its email to the
   * account the code signs in to. Checked before the code is spent; null when
   * none was sent.
   */
  private async linkProof(idToken: string | undefined): Promise<FirebaseIdentity | null> {
    if (idToken === undefined) return null;
    const check = await this.firebase.check(idToken);
    if (check.kind === 'off') throw firebaseOff();
    if (check.kind === 'invalid' || !check.who.email) throw firebaseTokenRefused();
    return check.who;
  }

  /**
   * Adds a proved email to an account in the transaction's tenant, so it signs
   * in with it from then on. Only to an account with no email or this one: an
   * account's email is never replaced from a sign-in, and an email another
   * account here holds is not taken from it. The email added, or null.
   */
  private async linkEmail(
    client: PoolClient,
    audit: (event: AuditEvent) => void,
    userId: string,
    who: FirebaseIdentity,
  ): Promise<string | null> {
    const email = who.email as string;
    const { rows } = await client.query<{ email: string | null }>('SELECT email FROM app_user WHERE id = $1', [userId]);
    const current = rows[0]?.email ?? null;
    if (current === email) return email;
    const added =
      current === null &&
      (await unlessTaken(
        client,
        async () =>
          (await client.query('UPDATE app_user SET email = $1 WHERE id = $2 AND email IS NULL', [email, userId]))
            .rowCount === 1,
      ));
    audit(
      added
        ? {
            action: 'app_user.email_linked',
            entityType: 'app_user',
            entityId: userId,
            summary: `${email} added to sign in with (${who.provider})`,
            before: { email: null },
            after: { email, provider: who.provider },
          }
        : {
            action: 'app_user.email_link_refused',
            entityType: 'app_user',
            entityId: userId,
            summary:
              current === null
                ? `${email} not added: another account here uses it`
                : `${email} not added: the account already signs in with another email`,
          },
    );
    return added ? email : null;
  }

  /**
   * linkEmail for a teacher: the email goes on the creator's account and on
   * the creator tenant (0238's creator_email), which is how a Google or email
   * sign-in finds the tenant again. One creator tenant per email; a tenant
   * that already has a different one keeps it.
   */
  private async linkCreatorEmail(
    client: PoolClient,
    audit: (event: AuditEvent) => void,
    tenantId: string,
    userId: string,
    who: FirebaseIdentity,
  ): Promise<string | null> {
    const email = who.email as string;
    const tenant = await client.query<{ creator_email: string | null }>(
      'SELECT creator_email FROM tenant WHERE id = $1',
      [tenantId],
    );
    const current = tenant.rows[0]?.creator_email ?? null;
    let onTenant = current === email;
    if (current === null) {
      onTenant = await unlessTaken(
        client,
        async () =>
          (
            await client.query(
              'UPDATE tenant SET creator_email = $1 WHERE id = $2 AND creator_email IS NULL',
              [email, tenantId],
            )
          ).rowCount === 1,
      );
      if (onTenant) {
        audit({
          action: 'tenant.creator_email_linked',
          entityType: 'tenant',
          entityId: tenantId,
          summary: `${email} added to sign in to this studio with (${who.provider})`,
          before: { creatorEmail: null },
          after: { creatorEmail: email },
        });
      }
    }
    if (!onTenant) {
      audit({
        action: 'tenant.creator_email_link_refused',
        entityType: 'tenant',
        entityId: tenantId,
        summary:
          current === null
            ? `${email} not added: another teacher signs in with it`
            : `${email} not added: this studio already signs in with another email`,
      });
      return null;
    }
    // The tenant is what a Google or email sign-in finds; the account's own
    // email follows it where it can, and is only a convenience if it cannot.
    await this.linkEmail(client, audit, userId, who);
    return email;
  }

  /** The creator of the transaction's creator tenant, unless disabled. */
  private async creatorMember(client: PoolClient): Promise<{ id: string; full_name: string } | null> {
    const { rows } = await client.query<{ id: string; full_name: string; status: string }>(
      'SELECT u.id, u.full_name, u.status FROM creator_profile p JOIN app_user u ON u.id = p.user_id',
    );
    const found = rows[0];
    if (!found || found.status === 'disabled') return null;
    return { id: found.id, full_name: found.full_name };
  }

  /** The account for this email in the transaction's tenant, unless disabled. */
  private async memberByEmail(
    client: PoolClient,
    email: string,
  ): Promise<{ id: string; full_name: string } | null> {
    const { rows } = await client.query<{ id: string; full_name: string; status: string }>(
      'SELECT id, full_name, status FROM app_user WHERE email = $1',
      [email],
    );
    const found = rows[0];
    if (!found || found.status === 'disabled') return null;
    return { id: found.id, full_name: found.full_name };
  }

  /**
   * Everything a new creator tenant holds: its campus, the creator's account,
   * the preset's roles and cells granted to them, and the profile.
   */
  private async furnish(
    client: PoolClient,
    audit: (event: AuditEvent) => void,
    tenantId: string,
    body: CreatorSignupDto,
    displayName: string,
    legalName: string,
  ): Promise<{ id: string; full_name: string }> {
    const branch = await client.query<{ id: string }>(
      `INSERT INTO branch (tenant_id, code, name, state_code) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, STUDIO_BRANCH, displayName, body.stateCode],
    );
    const branchId = branch.rows[0]!.id;

    const made = await client.query<{ id: string; full_name: string }>(
      `INSERT INTO app_user (tenant_id, full_name, phone, status, last_login_at)
       VALUES ($1, $2, $3, 'active', now()) RETURNING id, full_name`,
      [tenantId, legalName, body.phone],
    );
    const user = made.rows[0]!;

    // The preset, as rows. The role keys are the preset's own data.
    await client.query(
      `INSERT INTO role (tenant_id, key, name, is_system)
       SELECT DISTINCT $1::uuid, p.role_key, p.role_name, true FROM app_creator_preset() p`,
      [tenantId],
    );
    const cells = await client.query<{ key: string; module: string; level: string }>(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       SELECT $1, r.id, p.module, p.level, NULL
         FROM app_creator_preset() p
         JOIN role r ON r.tenant_id = $1 AND r.key = p.role_key
       RETURNING (SELECT key FROM role WHERE id = role_id) AS key, module, level`,
      [tenantId],
    );
    await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id)
       SELECT $1, $2, r.id FROM role r
        WHERE r.tenant_id = $1 AND r.key IN (SELECT role_key FROM app_creator_preset())`,
      [tenantId, user.id],
    );

    const profile = await client.query<{ id: string }>(
      `INSERT INTO creator_profile (tenant_id, branch_id, user_id, display_name, legal_name, state_code)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, user.id, displayName, legalName, body.stateCode],
    );

    audit({
      action: 'tenant.opened',
      entityType: 'tenant',
      entityId: tenantId,
      summary: `Creator tenant opened for ${body.phone}`,
      after: { kind: 'creator', name: displayName, stateCode: body.stateCode },
    });
    audit({
      action: 'app_user.created',
      entityType: 'app_user',
      entityId: user.id,
      summary: `Signed up as a creator with ${body.phone}`,
      after: { id: user.id, fullName: user.full_name, phone: body.phone },
    });
    audit({
      action: 'creator_preset.applied',
      entityType: 'role_grant',
      entityId: user.id,
      summary: `Creator preset granted: ${cells.rows.length} cell(s)`,
      after: { cells: cells.rows },
    });
    audit({
      action: 'creator_profile.created',
      entityType: 'creator_profile',
      entityId: profile.rows[0]!.id,
      branchId,
      summary: `Creator "${displayName}" created`,
      after: { displayName, legalName, stateCode: body.stateCode },
    });
    return user;
  }

  /** The account for this phone in the transaction's tenant, unless disabled. */
  private async member(
    client: PoolClient,
    phone: string,
  ): Promise<{ id: string; full_name: string } | null> {
    const { rows } = await client.query<{ id: string; full_name: string; status: string }>(
      'SELECT id, full_name, status FROM app_user WHERE phone = $1',
      [phone],
    );
    const found = rows[0];
    if (!found || found.status === 'disabled') return null;
    return { id: found.id, full_name: found.full_name };
  }

  /**
   * The creator's GST standing (S4-PAY-04, ADR-0020): what ADR-0014's C4 seller
   * check asks of them besides KYC, and what a learner who buys now is given.
   */
  /**
   * What the platform takes from a sale of each of the creator's courses now,
   * and which rule says so (S4-PAY-02): the resolver the checkout uses, over
   * the open tenant's rules. A rule changed later reaches later sales only.
   */
  async commission(): Promise<CreatorCommission> {
    const me = currentContext()?.tenantId;
    if (!me) throw new UnauthorizedException('Sign-in required.');
    const open = await this.open.ids();
    const at = new Date();
    const { entries, rules } = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows: entries } = await client.query<{
        id: string;
        seller_course_id: string;
        title: string;
        category_slug: string | null;
      }>(
        `SELECT id, seller_course_id, title, category_slug
           FROM network_catalogue_entry
          WHERE seller_tenant_id = $1 AND seller_kind = 'creator'
          ORDER BY created_at DESC, id
          LIMIT 500`,
        [me],
      );
      const refs = [me, ...entries.flatMap((e) => [e.id, e.category_slug])];
      return { entries, rules: await commissionRulesFor(client, 'creator', refs) };
    });

    const fallback = resolveCommission(rules, {
      sellerKind: 'creator',
      courseRef: '',
      creatorRef: '',
      categoryRef: null,
      at,
    });
    const courses = entries.flatMap((e) => {
      const rule = resolveCommission(rules, {
        sellerKind: 'creator',
        courseRef: e.id,
        creatorRef: me,
        categoryRef: e.category_slug,
        at,
      });
      if (!rule) return [];
      return [
        {
          entryId: e.id,
          courseId: e.seller_course_id,
          title: e.title,
          rateBp: rule.rateBp,
          gstRateBp: rule.gstRateBp,
          scope: rule.scope,
          promoLabel: rule.promoLabel,
          until: rule.effectiveTo?.toISOString() ?? null,
        },
      ];
    });
    return { defaultRateBp: fallback?.scope === 'default' ? fallback.rateBp : null, courses };
  }

  async gst(): Promise<CreatorGstDto> {
    const { profileId: _profile, branchId: _branch, ...gst } = await this.db.withCurrentTenant((client) =>
      this.gstRow(client),
    );
    return gst;
  }

  /**
   * Records a GSTIN, or the below-threshold declaration - one of the two.
   *
   * The GSTIN is the creator tenant's own `tenant.gstin`, which 0054's
   * app_campus_gst reads for their campus exactly as it does a school's, so a
   * registered creator's sale is a tax invoice by the path every school's
   * takes. It must be registered in the state the creator supplies from: a
   * registration does not cross a border, and the check (0054) refuses one
   * that disagrees. A declaration clears any GSTIN; a GSTIN leaves the
   * declaration on record but takes precedence over it.
   *
   * Neither touches an order already opened: each is fixed with what it was
   * opened under (0161).
   */
  async setGst(body: SetCreatorGstDto): Promise<CreatorGstDto> {
    const declaring = body.belowThreshold === true;
    const typed = body.gstin?.trim() ? normaliseGstin(body.gstin) : null;
    if (declaring === Boolean(typed)) {
      throw new BadRequestException('Give either a GSTIN or belowThreshold: true - one of the two.');
    }
    if (body.belowThreshold === false) {
      throw new BadRequestException('belowThreshold can only be declared, as true.');
    }
    if (typed) {
      const problem = gstinProblem(typed);
      if (problem) throw new UnprocessableEntityException(problem);
    }

    await this.db.mutate(async (client, audit) => {
      const before = await this.gstRow(client);
      if (typed && typed.slice(0, 2) !== before.stateCode) {
        throw new UnprocessableEntityException(
          `That GSTIN is registered in ${gstStateName(typed.slice(0, 2))}, but you supply from ` +
            `${gstStateName(before.stateCode) ?? before.stateCode}. A registration covers one state.`,
        );
      }
      if (typed) {
        await client.query('UPDATE tenant SET gstin = $1 WHERE id = app_current_tenant_id()', [typed]);
      } else {
        await client.query('UPDATE tenant SET gstin = NULL WHERE id = app_current_tenant_id()');
        await client.query(
          `UPDATE creator_profile
              SET turnover_below_threshold_at = now(), turnover_declaration_version = $1`,
          [TURNOVER_DECLARATION_VERSION],
        );
      }
      const after = await this.gstRow(client);
      audit({
        action: typed ? 'creator.gstin_recorded' : 'creator.turnover_declared_below_threshold',
        entityType: 'creator_profile',
        entityId: before.profileId,
        branchId: before.branchId,
        summary: typed
          ? `GSTIN ${typed} recorded: sales from now on are tax invoices`
          : 'Turnover declared below the GST registration threshold: sales from now on are bills of supply',
        before: { status: before.status, gstin: before.gstin, declarationVersion: before.declarationVersion },
        after: {
          status: after.status,
          gstin: after.gstin,
          declarationVersion: after.declarationVersion,
          ...(typed ? {} : { declarationText: TURNOVER_DECLARATION_TEXT }),
        },
      });
    });
    return this.gst();
  }

  private async gstRow(
    client: PoolClient,
  ): Promise<CreatorGstDto & { profileId: string; branchId: string }> {
    const { rows } = await client.query<{
      id: string;
      branch_id: string;
      state_code: string;
      gstin: string | null;
      declared_at: Date | null;
      version: string | null;
    }>(
      `SELECT p.id, p.branch_id, p.state_code, g.gstin,
              p.turnover_below_threshold_at AS declared_at, p.turnover_declaration_version AS version
         FROM creator_profile p
         CROSS JOIN LATERAL app_campus_gst(p.branch_id) g`,
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No creator profile here.');
    const status = row.gstin ? 'registered' : row.declared_at ? 'below_threshold' : 'undeclared';
    return {
      profileId: row.id,
      branchId: row.branch_id,
      status,
      gstin: row.gstin,
      stateCode: row.state_code,
      declaredAt: row.declared_at?.toISOString() ?? null,
      declarationVersion: row.version,
      declarationText: TURNOVER_DECLARATION_TEXT,
      documentKind: status === 'registered' ? 'tax_invoice' : status === 'below_threshold' ? 'bill_of_supply' : null,
    };
  }

  /** The creator's own profile, in the caller's tenant. Another tenant has none to read. */
  async me(): Promise<CreatorProfileDto> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        tenant_id: string;
        slug: string;
        display_name: string;
        legal_name: string;
        state_code: string;
        state_name: string;
        phone: string;
        created_at: Date;
        bio: string | null;
        subjects: string[];
        photo_updated_at: Date | null;
      }>(
        `SELECT p.id, p.tenant_id, t.slug, p.display_name, p.legal_name, p.state_code,
                gst_state_name(p.state_code) AS state_name, t.creator_phone AS phone, p.created_at,
                p.bio, p.subjects, CASE WHEN p.photo_key IS NULL THEN NULL ELSE p.photo_updated_at END
                  AS photo_updated_at
           FROM creator_profile p
           JOIN tenant t ON t.id = p.tenant_id`,
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No creator profile here.');
      return {
        id: row.id,
        tenantId: row.tenant_id,
        tenantSlug: row.slug,
        displayName: row.display_name,
        legalName: row.legal_name,
        stateCode: row.state_code,
        stateName: row.state_name,
        phone: row.phone,
        createdAt: row.created_at.toISOString(),
        bio: row.bio,
        subjects: row.subjects,
        photoUpdatedAt: row.photo_updated_at?.toISOString() ?? null,
      };
    });
  }

  /**
   * Changes what learners see: the display name, the bio and the subjects.
   * Absent fields stay as they are. Subjects are trimmed, blanks dropped and
   * repeats folded case-insensitively, so "Maths, maths " is one subject.
   */
  async updateMe(body: UpdateCreatorProfileDto): Promise<CreatorProfileDto> {
    const changes: { displayName?: string; bio?: string | null; subjects?: string[] } = {};
    if (body.displayName !== undefined) {
      const name = body.displayName.trim();
      if (!name) throw new BadRequestException('A display name cannot be blank.');
      changes.displayName = name;
    }
    if (body.bio !== undefined) changes.bio = body.bio?.trim() ? body.bio.trim() : null;
    if (body.subjects !== undefined) {
      const seen = new Set<string>();
      changes.subjects = [];
      for (const raw of body.subjects) {
        const label = raw.trim().replace(/\s+/g, ' ');
        if (!label || seen.has(label.toLowerCase())) continue;
        seen.add(label.toLowerCase());
        changes.subjects.push(label);
      }
    }
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('Nothing to change: send displayName, bio or subjects.');
    }

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        branch_id: string;
        display_name: string;
        bio: string | null;
        subjects: string[];
      }>('SELECT id, branch_id, display_name, bio, subjects FROM creator_profile FOR UPDATE');
      const before = rows[0];
      if (!before) throw new NotFoundException('No creator profile here.');

      await client.query(
        `UPDATE creator_profile
            SET display_name = COALESCE($1, display_name),
                bio          = CASE WHEN $2::boolean THEN $3 ELSE bio END,
                subjects     = COALESCE($4::text[], subjects)
          WHERE id = $5`,
        [
          changes.displayName ?? null,
          'bio' in changes,
          changes.bio ?? null,
          changes.subjects ?? null,
          before.id,
        ],
      );

      const was = { displayName: before.display_name, bio: before.bio, subjects: before.subjects };
      audit({
        action: 'creator.profile_updated',
        entityType: 'creator_profile',
        entityId: before.id,
        branchId: before.branch_id,
        summary: `Profile updated: ${Object.keys(changes).join(', ')}`,
        before: Object.fromEntries(Object.keys(changes).map((k) => [k, was[k as keyof typeof was]])),
        after: changes,
      });
    });
    await this.publish();
    return this.me();
  }

  /**
   * Copies what learners may see of this creator into the open tenant, where
   * the marketplace reads it (S4-API-25): display name, bio, subjects and the
   * photograph's key - never the legal name, state, phone or KYC. A changed
   * display name also renames the creator on their catalogue entries, so the
   * shelf and the teacher page agree.
   *
   * A second transaction, in the open tenant, after the creator's own has
   * committed. Idempotent: it writes the profile as it now stands, so a
   * failure here is mended by the creator's next save.
   */
  private async publish(): Promise<void> {
    const profile = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        tenant_id: string;
        display_name: string;
        bio: string | null;
        subjects: string[];
        photo_key: string | null;
        photo_content_type: string | null;
        photo_updated_at: Date | null;
      }>(
        `SELECT tenant_id, display_name, bio, subjects, photo_key, photo_content_type, photo_updated_at
           FROM creator_profile`,
      );
      return rows[0];
    });
    if (!profile) return;

    const open = await this.open.ids();
    const by = currentContext()?.actorLabel ?? profile.display_name;
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: by, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string; inserted: boolean }>(
          `INSERT INTO market_seller_profile
             (tenant_id, branch_id, seller_tenant_id, display_name, bio, subjects,
              photo_key, photo_content_type, photo_updated_at)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (tenant_id, seller_tenant_id) DO UPDATE
              SET display_name = EXCLUDED.display_name, bio = EXCLUDED.bio, subjects = EXCLUDED.subjects,
                  photo_key = EXCLUDED.photo_key, photo_content_type = EXCLUDED.photo_content_type,
                  photo_updated_at = EXCLUDED.photo_updated_at
           RETURNING id, (xmax = 0) AS inserted`,
          [
            open.branchId,
            profile.tenant_id,
            profile.display_name,
            profile.bio,
            profile.subjects,
            profile.photo_key,
            profile.photo_content_type,
            profile.photo_updated_at,
          ],
        );
        const renamed = await client.query(
          `UPDATE network_catalogue_entry SET seller_name = $2
            WHERE seller_tenant_id = $1 AND seller_name IS DISTINCT FROM $2`,
          [profile.tenant_id, profile.display_name],
        );
        audit({
          action: 'market_seller_profile.published',
          entityType: 'market_seller_profile',
          entityId: rows[0]?.id,
          branchId: open.branchId,
          summary: `Public profile of ${profile.display_name} ${rows[0]?.inserted ? 'published' : 'updated'}`,
          after: {
            sellerTenantId: profile.tenant_id,
            hasBio: profile.bio !== null,
            subjects: profile.subjects.length,
            hasPhoto: profile.photo_key !== null,
            entriesRenamed: renamed.rowCount ?? 0,
          },
        });
      },
    );
  }

  /**
   * Stores a photograph and points the profile at it, as a student's is
   * stored: the new object first, the row second, the old object removed only
   * once the row names the new one. A row that refuses the change leaves no
   * orphan behind.
   */
  async setPhoto(body: Buffer, contentType: string): Promise<CreatorProfileDto> {
    const { tenantId, profileId } = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string; tenant_id: string }>(
        'SELECT id, tenant_id FROM creator_profile',
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No creator profile here.');
      return { tenantId: row.tenant_id, profileId: row.id };
    });

    const key = objectKey(tenantId, 'creator-photo', profileId);
    await this.files.put(key, body, contentType);

    const previous = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ branch_id: string; photo_key: string | null }>(
          'SELECT branch_id, photo_key FROM creator_profile WHERE id = $1 FOR UPDATE',
          [profileId],
        );
        const was = rows[0];
        if (!was) throw new NotFoundException('No creator profile here.');
        await client.query(
          `UPDATE creator_profile
              SET photo_key = $2, photo_content_type = $3, photo_updated_at = now()
            WHERE id = $1`,
          [profileId, key, contentType],
        );
        audit({
          action: was.photo_key ? 'creator.photo_replaced' : 'creator.photo_added',
          entityType: 'creator_profile',
          entityId: profileId,
          branchId: was.branch_id,
          summary: was.photo_key ? 'Profile photograph replaced' : 'Profile photograph added',
          after: { contentType, bytes: body.byteLength },
        });
        return was.photo_key;
      })
      .catch(async (error: unknown) => {
        await this.files.remove(key).catch(() => undefined);
        throw error;
      });

    // Published before the old object goes, so the teacher page never names a removed file.
    await this.publish();
    if (previous) await this.files.remove(previous).catch(() => undefined);
    return this.me();
  }

  /** The creator's own photograph. A key that does not start with this tenant is no photograph. */
  async photo(): Promise<ObjectStream> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ tenant_id: string; photo_key: string | null }>(
        'SELECT tenant_id, photo_key FROM creator_profile',
      );
      return rows[0];
    });
    if (!row?.photo_key || tenantOf(row.photo_key) !== row.tenant_id) {
      throw new NotFoundException('No photograph.');
    }
    const object = await this.files.open(row.photo_key);
    if (!object) throw new NotFoundException('No photograph.');
    return object;
  }
}
