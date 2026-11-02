import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { AuthService } from '../auth/auth.service';
import type { DeviceInfo } from '../auth/auth.service';
import { FirebaseVerifier } from '../auth/firebase';
import { DatabaseService } from '../database/database.service';
import { currentContext, NoTenantContextError } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OPEN_TENANT_SLUG, OpenTenant } from './open-tenant';
import { firebaseOff, firebaseTokenRefused, recordFirebaseProof } from './firebase-proof';
import { ADULT_CONFIRMATION } from './open.dto';
import type {
  AddChildDto,
  ChildDto,
  ConsentPurpose,
  ConsentTextDto,
  FamilyDto,
  OpenFirebaseSignupDto,
  OpenSignupDto,
  OpenSignupResultDto,
} from './open.dto';

interface ChildRow {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  grade_label: string | null;
  consent_id: string;
  version: string;
  given_at: Date;
}

const CHILD_COLUMNS = `l.id, l.full_name, to_char(l.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
       l.grade_label, l.consent_id, t.version, c.given_at`;
const CHILD_FROM = `learner_profile l
       JOIN consent_record c ON c.id = l.consent_id
       JOIN consent_text t ON t.id = c.consent_text_id`;

const toChild = (row: ChildRow): ChildDto => ({
  id: row.id,
  fullName: row.full_name,
  dateOfBirth: row.date_of_birth,
  gradeLabel: row.grade_label,
  consentId: row.consent_id,
  consentVersion: row.version,
  consentGivenAt: row.given_at.toISOString(),
});

/**
 * Families who learn without a school (S3-API-09).
 *
 * Everything here runs inside the open learning tenant, so row level security
 * does the isolating: there is no query in this file that could name a
 * school's row and see it. What this service adds is the order things happen
 * in - an account only after a correct one-time code, a child only after a
 * recorded consent - and the record of each step.
 */
@Injectable()
export class OpenLearningService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly open: OpenTenant,
    private readonly firebase: FirebaseVerifier,
  ) {}

  // ---------------------------------------------------------- consent text

  /** The wording a parent is shown now, for one purpose. */
  async consentText(purpose: ConsentPurpose): Promise<ConsentTextDto> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, (client) => this.currentText(client, purpose));
    if (!row) throw new NotFoundException('No consent text is published for that purpose.');
    return {
      purpose,
      version: row.version,
      body: row.body,
      publishedAt: row.published_at.toISOString(),
    };
  }

  private async currentText(
    client: PoolClient,
    purpose: ConsentPurpose,
  ): Promise<{ id: string; version: string; body: string; published_at: Date } | undefined> {
    const { rows } = await client.query<{
      id: string;
      version: string;
      body: string;
      published_at: Date;
    }>(
      `SELECT id, version, body, published_at FROM consent_text
        WHERE purpose = $1 AND published_at <= now()
        ORDER BY published_at DESC, created_at DESC LIMIT 1`,
      [purpose],
    );
    return rows[0];
  }

  // --------------------------------------------------------------- sign-up

  /** Sends a code, through the same challenge table and limits as any sign-in. */
  requestCode(phone: string): Promise<void> {
    return this.auth.requestOtp(OPEN_TENANT_SLUG, phone);
  }

  /**
   * A correct code makes an account, a family, and a session - together, in
   * the transaction that spends the code.
   *
   * Safe to replay. The code is single use, so sending the same request again
   * is a wrong code and creates nothing. A parent who signs up a second time
   * with a fresh code is signed in to the account and family they already
   * have: the phone is unique within the tenant and so is a family's owner,
   * and both inserts yield to the row that is there.
   *
   * Every failure is the same 401 as a wrong code, whatever the reason, so a
   * correct guess reveals nothing a wrong one does not.
   */
  async signUp(body: OpenSignupDto, device: DeviceInfo): Promise<OpenSignupResultDto> {
    // Only adults sign up (ADR-0020 section 4, as amended by META-73). Before
    // the code is spent and before anything is written: a child has no
    // sign-up path, so nothing of theirs is ever held from one.
    if (body.adultConfirmed !== true) {
      throw new UnprocessableEntityException(
        'Only adults sign up. A parent adds their children from their own account after signing up.',
      );
    }

    const { tenantId, branchId } = await this.open.ids();
    const fullName = body.fullName.trim();
    const familyName = (body.familyName ?? body.fullName).trim();

    const outcome = await this.db.mutateAsTenant(
      {
        tenantId,
        actorLabel: 'Open learning sign-up',
        ip: device.ip,
        requestId: currentRequestId(),
      },
      async (client, audit) => {
        const challenge = await this.auth.consumeOtp(client, audit, body.phone, body.code);
        if (!challenge) return null;

        const inserted = await client.query<{ id: string; full_name: string }>(
          `INSERT INTO app_user (tenant_id, full_name, phone, status, last_login_at)
           VALUES ($1, $2, $3, 'active', now())
           ON CONFLICT (tenant_id, phone) WHERE phone IS NOT NULL DO NOTHING
           RETURNING id, full_name`,
          [tenantId, fullName, body.phone],
        );
        let user = inserted.rows[0];
        const created = Boolean(user);

        if (user) {
          audit({
            action: 'app_user.created',
            entityType: 'app_user',
            entityId: user.id,
            summary: `Signed up to open learning as ${body.phone}`,
            after: { id: user.id, fullName: user.full_name, phone: body.phone },
          });
        } else {
          const found = await this.existing(client, audit, body.phone, challenge);
          if (!found) return null;
          user = found;
        }

        return this.finishSignUp(client, audit, { tenantId, branchId }, user, familyName, created, 'otp', device);
      },
    );

    if (!outcome) throw new UnauthorizedException('That code is not valid.');
    return outcome;
  }

  /**
   * Signing up with what Firebase proved - a Google account or an opened
   * email link (ADR-0030, S4-PUB-26) - instead of a phone code.
   *
   * The account is made with the verified email and no phone. Somebody whose
   * email already has an account here is signed in to it and nothing new is
   * made, exactly as a phone that signs up twice. The adult confirmation is
   * checked first, before the token is looked at or anything is written.
   *
   * Unlike a phone code, a refusal here can say what went wrong: only the
   * owner of an email can hold a token proving it, so "this email has no
   * account" tells nobody anything they could not already find out.
   */
  async signUpWithFirebase(body: OpenFirebaseSignupDto, device: DeviceInfo): Promise<OpenSignupResultDto> {
    if (body.adultConfirmed !== true) {
      throw new UnprocessableEntityException(
        'Only adults sign up. A parent adds their children from their own account after signing up.',
      );
    }
    const check = await this.firebase.check(body.idToken);
    if (check.kind === 'off') throw firebaseOff();

    const { tenantId, branchId } = await this.open.ids();
    const fullName = body.fullName.trim();
    const familyName = (body.familyName ?? body.fullName).trim();
    if (!fullName || !familyName) throw new BadRequestException('Names must not be blank.');
    const context = { tenantId, actorLabel: 'Open learning sign-up', ip: device.ip, requestId: currentRequestId() };

    if (check.kind === 'invalid' || !check.who.email) {
      await this.db.mutateAsTenant(context, (_client, audit) => {
        audit({
          action: 'auth.firebase_failed',
          entityType: 'app_user',
          summary: 'A sign-up with a Firebase token that did not verify, or proved no email',
        });
        return Promise.resolve();
      });
      throw firebaseTokenRefused();
    }
    const who = check.who;
    const email = who.email as string;

    const outcome = await this.db.mutateAsTenant(context, async (client, audit) => {
      await recordFirebaseProof(client, tenantId, who, 'sign_up');
      const inserted = await client.query<{ id: string; full_name: string }>(
        `INSERT INTO app_user (tenant_id, full_name, email, status, last_login_at)
         VALUES ($1, $2, $3, 'active', now())
         ON CONFLICT (tenant_id, email) WHERE email IS NOT NULL DO NOTHING
         RETURNING id, full_name`,
        [tenantId, fullName, email],
      );
      let user = inserted.rows[0];
      const created = Boolean(user);
      if (user) {
        audit({
          action: 'app_user.created',
          entityType: 'app_user',
          entityId: user.id,
          summary: `Signed up to open learning with ${email} (${who.provider})`,
          after: { id: user.id, fullName: user.full_name, email, provider: who.provider },
        });
      } else {
        const existing = await client.query<{ id: string; full_name: string; status: string }>(
          'SELECT id, full_name, status FROM app_user WHERE email = $1',
          [email],
        );
        const found = existing.rows[0];
        if (!found || found.status === 'disabled') {
          audit({
            action: 'auth.firebase_failed',
            entityType: 'app_user',
            entityId: found?.id,
            summary: `Firebase ${who.provider} proof for ${email}, whose open learning account is disabled`,
          });
          return null;
        }
        user = { id: found.id, full_name: found.full_name };
      }
      return this.finishSignUp(client, audit, { tenantId, branchId }, user, familyName, created, 'firebase', device);
    });

    if (!outcome) {
      throw new ForbiddenException({ statusCode: 403, message: 'This account is closed.', reason: 'disabled' });
    }
    return outcome;
  }

  /**
   * What every sign-up does once it knows the person - by a spent code or by
   * a Firebase proof: records the adult confirmation, makes or finds the
   * family, grants the open_adult preset and starts the session. Inside the
   * caller's transaction, so all of it happens with the proof or none of it.
   */
  private async finishSignUp(
    client: PoolClient,
    audit: AuditRecorder,
    { tenantId, branchId }: { tenantId: string; branchId: string },
    user: { id: string; full_name: string },
    familyName: string,
    created: boolean,
    method: 'otp' | 'firebase',
    device: DeviceInfo,
  ): Promise<OpenSignupResultDto> {
    // The person's own word that they are an adult, as the form put it.
    // Recorded on every sign-up, a repeat one included: each is a fresh
    // statement, made to whatever wording was shown at the time.
    audit({
      action: 'open_signup.adult_confirmed',
      entityType: 'app_user',
      entityId: user.id,
      summary: `Confirmed 18 or older at sign-up (text ${ADULT_CONFIRMATION.version})`,
      after: {
        adultConfirmed: true,
        textVersion: ADULT_CONFIRMATION.version,
        text: ADULT_CONFIRMATION.text,
      },
    });

    const family = await client.query<{ id: string }>(
      `INSERT INTO family (tenant_id, branch_id, owner_user_id, display_name)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, owner_user_id) DO NOTHING
       RETURNING id`,
      [tenantId, branchId, user.id, familyName],
    );
    let familyId = family.rows[0]?.id;
    if (familyId) {
      audit({
        action: 'family.created',
        entityType: 'family',
        entityId: familyId,
        branchId,
        summary: `Family "${familyName}" created`,
        after: { id: familyId, displayName: familyName, ownerUserId: user.id },
      });
    } else {
      const mine = await client.query<{ id: string }>('SELECT id FROM family WHERE owner_user_id = $1', [
        user.id,
      ]);
      familyId = mine.rows[0]?.id;
    }
    // The insert yielded to a family that the select then could not find:
    // only possible if it was deleted in between, and nothing deletes one.
    if (!familyId) throw new Error(`No family for ${user.id} after sign-up.`);

    // What an adult may do is the open_adult preset (migration 0165).
    // Granted on every sign-up, so an account from before the preset
    // existed is healed by signing up again rather than locked out.
    const granted = await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id)
       SELECT $1, $2, r.id FROM role r WHERE r.key = 'open_adult' AND r.is_system
       ON CONFLICT DO NOTHING`,
      [tenantId, user.id],
    );
    if (granted.rowCount) {
      audit({
        action: 'role_grant.created',
        entityType: 'app_user',
        entityId: user.id,
        summary: 'Preset open_adult granted at sign-up',
        after: { preset: 'open_adult' },
      });
    }

    const tokens = await this.auth.startSession(client, audit, tenantId, user, method, device);
    return { ...tokens, familyId, created };
  }

  /** The account a phone already has here, unless it is disabled. */
  private async existing(
    client: PoolClient,
    audit: AuditRecorder,
    phone: string,
    challenge: string,
  ): Promise<{ id: string; full_name: string } | null> {
    const existing = await client.query<{ id: string; full_name: string; status: string }>(
      'SELECT id, full_name, status FROM app_user WHERE phone = $1',
      [phone],
    );
    const found = existing.rows[0];
    if (!found || found.status === 'disabled') {
      audit({
        action: 'auth.otp_failed',
        entityType: 'otp_challenge',
        entityId: challenge,
        summary: `Correct code for ${phone}, whose open learning account is disabled`,
      });
      return null;
    }
    return { id: found.id, full_name: found.full_name };
  }

  // ---------------------------------------------------------------- family

  async family(userId: string): Promise<FamilyDto> {
    return this.db.withCurrentTenant(async (client) => {
      const family = await this.familyOf(client, userId);
      const { rows } = await client.query<ChildRow>(
        `SELECT ${CHILD_COLUMNS} FROM ${CHILD_FROM}
          WHERE l.family_id = $1 ORDER BY l.created_at`,
        [family.id],
      );
      return { id: family.id, displayName: family.display_name, children: rows.map(toChild) };
    });
  }

  private async familyOf(
    client: PoolClient,
    userId: string,
  ): Promise<{ id: string; branch_id: string; display_name: string }> {
    const { rows } = await client.query<{ id: string; branch_id: string; display_name: string }>(
      'SELECT id, branch_id, display_name FROM family WHERE owner_user_id = $1',
      [userId],
    );
    if (!rows[0]) throw new NotFoundException('No family on this account.');
    return rows[0];
  }

  // -------------------------------------------------------------- children

  /**
   * Adds a child, which is a consent first and a profile second.
   *
   * The consent must be to the text published now - a client that showed an
   * older wording gets a 409 and the current version to show instead. The
   * database then refuses a profile with no consent, another family's, one
   * for a different purpose or one already withdrawn, so this is the first of
   * two checks rather than the only one.
   *
   * Replays return the child the key already made, with no second consent.
   * Two copies racing each other meet at the consent's unique key: the second
   * insert waits for the first to commit, finds the row, and returns the same
   * child.
   */
  async addChild(
    userId: string,
    body: AddChildDto,
    device: DeviceInfo,
  ): Promise<{ child: ChildDto; replayed: boolean }> {
    const replay = await this.db.withCurrentTenant((client) =>
      this.childByKey(client, userId, body.idempotencyKey),
    );
    if (replay) return { child: replay, replayed: true };

    const context = currentContext();
    if (!context) throw new NoTenantContextError();

    return this.db.mutate(async (client, audit) => {
      const family = await this.familyOf(client, userId);
      const text = await this.currentText(client, 'child_account');
      if (!text) throw new ConflictException('No consent text is published; a child cannot be added.');
      if (text.version !== body.consent.textVersion) {
        throw new ConflictException(
          `Consent was given to version ${body.consent.textVersion}, and the current text is ` +
            `${text.version}. Show the current text and ask again.`,
        );
      }

      const parent = await client.query<{ full_name: string }>(
        'SELECT full_name FROM app_user WHERE id = $1',
        [userId],
      );
      const label = parent.rows[0]?.full_name ?? context.actorLabel ?? 'Parent';
      const fullName = body.fullName.trim();

      const consent = await client.query<{ id: string; given_at: Date }>(
        `INSERT INTO consent_record
           (tenant_id, branch_id, family_id, given_by_user_id, given_by_label, purpose,
            consent_text_id, subject_name, ip, user_agent, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'child_account', $6, $7, $8, $9, $10)
         ON CONFLICT (tenant_id, family_id, idempotency_key) WHERE idempotency_key IS NOT NULL
         DO NOTHING
         RETURNING id, given_at`,
        [
          context.tenantId,
          family.branch_id,
          family.id,
          userId,
          label,
          text.id,
          fullName,
          device.ip ?? null,
          device.userAgent ?? null,
          body.idempotencyKey,
        ],
      );

      const consentRow = consent.rows[0];
      if (!consentRow) {
        // Lost a race with an identical request, which has now committed.
        const raced = await this.childByKey(client, userId, body.idempotencyKey);
        audit({
          action: 'learner.replayed',
          entityType: 'learner_profile',
          entityId: raced?.id,
          branchId: family.branch_id,
          summary: 'A repeated request to add a child found the child already added',
        });
        return { child: raced as ChildDto, replayed: true };
      }

      audit({
        action: 'consent.given',
        entityType: 'consent_record',
        entityId: consentRow.id,
        branchId: family.branch_id,
        summary: `${label} consented to a child account for ${fullName} (text ${text.version})`,
        after: {
          id: consentRow.id,
          purpose: 'child_account',
          textVersion: text.version,
          subjectName: fullName,
          givenBy: userId,
        },
      });

      const learner = await client.query<{ id: string }>(
        `INSERT INTO learner_profile
           (tenant_id, branch_id, family_id, consent_id, full_name, date_of_birth, grade_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          context.tenantId,
          family.branch_id,
          family.id,
          consentRow.id,
          fullName,
          body.dateOfBirth ?? null,
          body.gradeLabel?.trim() || null,
        ],
      );
      const learnerId = learner.rows[0]?.id as string;

      const child: ChildDto = {
        id: learnerId,
        fullName,
        dateOfBirth: body.dateOfBirth ?? null,
        gradeLabel: body.gradeLabel?.trim() || null,
        consentId: consentRow.id,
        consentVersion: text.version,
        consentGivenAt: consentRow.given_at.toISOString(),
      };

      audit({
        action: 'learner.created',
        entityType: 'learner_profile',
        entityId: learnerId,
        branchId: family.branch_id,
        summary: `Child profile for ${fullName} added`,
        after: child,
      });

      return { child, replayed: false };
    });
  }

  private async childByKey(
    client: PoolClient,
    userId: string,
    key: string,
  ): Promise<ChildDto | null> {
    const { rows } = await client.query<ChildRow>(
      `SELECT ${CHILD_COLUMNS}
         FROM consent_record c
         JOIN family f ON f.id = c.family_id
         JOIN consent_text t ON t.id = c.consent_text_id
         LEFT JOIN learner_profile l ON l.consent_id = c.id
        WHERE f.owner_user_id = $1 AND c.idempotency_key = $2 AND c.purpose = 'child_account'`,
      [userId, key],
    );
    const row = rows[0];
    if (!row) return null;
    if (!row.id) {
      // The key was used, and the child it made has since been removed with
      // its consent. Recreating them silently would undo a withdrawal.
      throw new ConflictException(
        'That request was already handled, and the child it added has since been removed.',
      );
    }
    return toChild(row);
  }

  /**
   * Withdraws a child's consent, and removes the child with it.
   *
   * The consent text promises exactly this. The consent record stays, stamped
   * withdrawn, because "they agreed on the 3rd and withdrew on the 9th" is the
   * record a regulator asks for; the profile goes, because that is what
   * withdrawing means.
   */
  async withdrawConsent(userId: string, learnerId: string, reason: string | undefined): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<ChildRow & { family_id: string; branch_id: string }>(
        `SELECT ${CHILD_COLUMNS}, l.family_id, l.branch_id
           FROM ${CHILD_FROM}
           JOIN family f ON f.id = l.family_id
          WHERE l.id = $1 AND f.owner_user_id = $2
          FOR UPDATE OF l, c`,
        [learnerId, userId],
      );
      const row = rows[0];
      // Another family's child and no child at all are the same answer.
      if (!row) throw new NotFoundException('No such child in this family.');

      await client.query(
        `UPDATE consent_record SET withdrawn_at = now(), withdrawn_reason = $2
          WHERE id = $1 AND withdrawn_at IS NULL`,
        [row.consent_id, reason?.trim() || null],
      );
      await client.query('DELETE FROM learner_profile WHERE id = $1', [row.id]);

      audit({
        action: 'consent.withdrawn',
        entityType: 'consent_record',
        entityId: row.consent_id,
        branchId: row.branch_id,
        reason: reason?.trim() || undefined,
        summary: `Consent for ${row.full_name} withdrawn`,
      });
      audit({
        action: 'learner.removed',
        entityType: 'learner_profile',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `Child profile for ${row.full_name} removed with its consent`,
        before: toChild(row),
      });
    });
  }
}
