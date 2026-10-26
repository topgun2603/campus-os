import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { DeviceInfo } from '../auth/auth.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import {
  LINK_CODE_DEFAULT_HOURS,
  LINK_FAILURE_WINDOW_MINUTES,
  LINK_MAX_FAILURES,
  generateLinkCode,
  hashLinkCode,
  normaliseLinkCode,
} from './link-code';
import type {
  FamilyLinkDto,
  IssueLinkCodeDto,
  LinkCodeIssuedDto,
  LinkToSchoolDto,
  SchoolLinkDto,
} from './links.dto';

/** The role a linked parent is granted, by its stable key. See the class comment. */
export const PARENT_ROLE_KEY = 'parent';

/** The one answer every refused code gets, whatever the reason was. */
const NOT_VALID = 'That code is not valid.';

/**
 * Why a code was refused. Recorded in the family's audit trail and never
 * told to the caller: a wrong code, a used one, another school's and an
 * expired one all look the same from outside.
 */
class LinkRefused extends Error {}

/** The school side had nothing live to end - it was ended already. */
class NothingToEnd extends Error {}

type Side = 'school' | 'family';

interface SchoolLinkRow {
  id: string;
  student_id: string;
  user_id: string;
  branch_id: string;
  family_ref: string;
  role_grant_id: string | null;
  guardian_created: boolean;
}

interface FamilyLinkRow {
  id: string;
  school_name: string;
  school_slug: string;
  student_label: string;
  learner_id: string | null;
  linked_at: Date;
  unlinked_at: Date | null;
  unlinked_by_side: Side | null;
}

const toSchoolLink = (row: FamilyLinkRow): SchoolLinkDto => ({
  id: row.id,
  schoolName: row.school_name,
  schoolSlug: row.school_slug,
  studentName: row.student_label,
  learnerId: row.learner_id,
  linkedAt: row.linked_at.toISOString(),
  unlinkedAt: row.unlinked_at?.toISOString() ?? null,
  unlinkedBySide: row.unlinked_by_side,
});

/**
 * Linking a family in open learning to their child's school (S3-API-10).
 *
 * **Identity across tenants.** 0001 is explicit that a person at two schools
 * is two app_user rows, and nothing here bends that: one row spanning tenants
 * would be a login whose data crosses schools, which is the thing row level
 * security exists to rule out. So a linked parent has an app_user in the open
 * tenant and one in the school, joined by the link rows and by the phone both
 * of them verified. What is avoided is a second row *within* a school: if the
 * school already has this phone - the parent it registered at admission - the
 * link uses that person, and their existing grants and guardianships stand.
 * Only a parent the school has never seen gets a new row.
 *
 * The parent then sees the child's school data by signing in to the school
 * with that phone, through the ordinary OTP flow, and reaches the child
 * through the ordinary rules: student_guardian, and a grant of the school's
 * own `parent` role scoped to own_children. Nothing in the read paths knows
 * a link exists. The role is chosen by its key because it is the preset the
 * school clones and tightens; which modules it reaches is the school's matrix.
 *
 * **Two tenants, two transactions.** The school side is written first and is
 * the one that decides reach. The family's view follows; if it cannot be
 * written the school side is ended again, so a failure leaves no grant that
 * the family cannot see or end.
 *
 * **Ending a link takes away what it added, and nothing else.** The
 * guardianship if the link created it; the grant if it created it and no other
 * live link of this parent's at that campus still leans on it; and the
 * parent's school sessions if they hold no grant at all afterwards.
 */
@Injectable()
export class LinksService {
  private readonly logger = new Logger(LinksService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  // ============================================================ the school

  /** A one-time code for one student, shown once and stored as a hash. */
  async issueCode(userId: string, studentId: string, body: IssueLinkCodeDto): Promise<LinkCodeIssuedDto> {
    const hours = body.expiresInHours ?? LINK_CODE_DEFAULT_HOURS;
    const code = generateLinkCode();
    const hash = hashLinkCode(normaliseLinkCode(code) as string);

    return this.db.mutate(async (client, audit) => {
      const student = await client.query<{ branch_id: string; full_name: string }>(
        'SELECT branch_id, full_name FROM student WHERE id = $1',
        [studentId],
      );
      const found = student.rows[0];
      if (!found) throw new NotFoundException('No such student.');

      const { rows } = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO guardian_link_code
           (tenant_id, branch_id, student_id, code_hash, for_phone, issued_by_user_id, expires_at)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, now() + ($6::int || ' hours')::interval)
         RETURNING id, expires_at`,
        [found.branch_id, studentId, hash, body.forPhone ?? null, userId, hours],
      );
      const issued = rows[0] as { id: string; expires_at: Date };

      // The code itself is not in the trail. The trail is read by more people
      // than the parent the code was printed for.
      audit({
        action: 'guardian_link_code.issued',
        entityType: 'guardian_link_code',
        entityId: issued.id,
        branchId: found.branch_id,
        summary:
          `Family link code issued for ${found.full_name}, valid ${hours}h` +
          (body.forPhone ? ` for ${body.forPhone}` : ''),
        after: {
          id: issued.id,
          studentId,
          forPhone: body.forPhone ?? null,
          expiresAt: issued.expires_at.toISOString(),
        },
      });

      return {
        id: issued.id,
        code,
        expiresAt: issued.expires_at.toISOString(),
        forPhone: body.forPhone ?? null,
      };
    });
  }

  /** Every family linked to this student, ended links included. */
  async studentLinks(studentId: string): Promise<FamilyLinkDto[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        family_label: string;
        relationship: string;
        linked_at: Date;
        unlinked_at: Date | null;
        unlinked_by_side: Side | null;
      }>(
        `SELECT id, family_label, relationship, linked_at, unlinked_at, unlinked_by_side
           FROM guardian_link WHERE student_id = $1 ORDER BY linked_at DESC`,
        [studentId],
      );
      return rows.map((r) => ({
        id: r.id,
        familyLabel: r.family_label,
        relationship: r.relationship,
        linkedAt: r.linked_at.toISOString(),
        unlinkedAt: r.unlinked_at?.toISOString() ?? null,
        unlinkedBySide: r.unlinked_by_side,
      }));
    });
  }

  /** The school ends a link. Its side first; the family's view follows. */
  async unlinkBySchool(studentId: string, linkId: string, reason: string | undefined): Promise<void> {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');

    let ended: { schoolName: string } | null = null;
    try {
      ended = await this.db.mutate((client, audit) =>
        this.endSchoolSide(client, audit, {
          linkId,
          studentId,
          side: 'school',
          label: context.actorLabel ?? 'The school',
          reason,
        }),
      );
    } catch (error) {
      if (!(error instanceof NothingToEnd)) throw error;
    }
    if (!ended) throw new NotFoundException('No live link with that id for this student.');

    // The family's view. Reach is already gone - it was decided on the side
    // just written - so a failure here leaves a stale line in the family's
    // list, not access. It is logged, and repeating the unlink cannot help
    // because the school side is ended; the family's own unlink tidies it.
    try {
      await this.endFamilySide(context.tenantId, linkId, 'school', `${ended.schoolName} (school)`, reason);
    } catch (error) {
      this.logger.error(`Ended school link ${linkId}, but not the family's view of it: ${(error as Error).message}`);
    }
  }

  // ============================================================ the family

  /**
   * A parent enters a school's code, consents, and is linked.
   *
   * Everything that can be checked without the school is checked first - the
   * failure limit, the consent version, the child profile - so a request that
   * would be refused anyway never touches a school. Then every way the code
   * can be wrong ends in the same 400, recorded in the family's own trail.
   */
  async link(userId: string, body: LinkToSchoolDto, device: DeviceInfo): Promise<SchoolLinkDto> {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    const open = await this.open.ids();

    const pre = await this.db.withCurrentTenant(async (client) => {
      const family = await client.query<{ id: string; branch_id: string; full_name: string; phone: string }>(
        `SELECT f.id, f.branch_id, u.full_name, u.phone
           FROM family f JOIN app_user u ON u.id = f.owner_user_id
          WHERE f.owner_user_id = $1`,
        [userId],
      );
      const failures = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_event
          WHERE actor_user_id = $1 AND action = 'family_link.failed'
            AND occurred_at > now() - ($2::int || ' minutes')::interval`,
        [userId, LINK_FAILURE_WINDOW_MINUTES],
      );
      const text = await client.query<{ id: string; version: string }>(
        `SELECT id, version FROM consent_text
          WHERE purpose = 'school_link' AND published_at <= now()
          ORDER BY published_at DESC, created_at DESC LIMIT 1`,
      );
      const learner = body.learnerId
        ? await client.query<{ id: string }>(
            'SELECT l.id FROM learner_profile l JOIN family f ON f.id = l.family_id WHERE l.id = $1 AND f.owner_user_id = $2',
            [body.learnerId, userId],
          )
        : null;
      return {
        family: family.rows[0],
        failures: failures.rows[0]?.n ?? 0,
        text: text.rows[0],
        learnerOk: !body.learnerId || Boolean(learner?.rows[0]),
      };
    });

    const family = pre.family;
    if (!family) throw new NotFoundException('No family on this account.');

    if (pre.failures >= LINK_MAX_FAILURES) {
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'family_link.throttled',
          entityType: 'family',
          entityId: family.id,
          branchId: family.branch_id,
          summary: `Link attempt refused: ${pre.failures} wrong codes in ${LINK_FAILURE_WINDOW_MINUTES} minutes`,
        });
        return Promise.resolve();
      });
      throw new HttpException('Too many wrong codes. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }

    if (!pre.text) throw new ConflictException('No consent text is published; linking is unavailable.');
    if (pre.text.version !== body.consent.textVersion) {
      throw new ConflictException(
        `Consent was given to version ${body.consent.textVersion}, and the current text is ` +
          `${pre.text.version}. Show the current text and ask again.`,
      );
    }
    if (!pre.learnerOk) throw new NotFoundException('No such child in this family.');

    const label = `${family.full_name} (open learning)`;
    let school: Awaited<ReturnType<LinksService['linkSchoolSide']>>;
    try {
      school = await this.linkSchoolSide(open.tenantId, family, label, body, device);
    } catch (error) {
      if (!(error instanceof LinkRefused)) throw error;
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'family_link.failed',
          entityType: 'family',
          entityId: family.id,
          branchId: family.branch_id,
          // For whoever investigates, not for the caller.
          summary: `Link code refused for school "${body.schoolSlug}": ${error.message}`,
        });
        return Promise.resolve();
      });
      throw new BadRequestException(NOT_VALID);
    }

    try {
      return await this.db.mutate(async (client, audit) => {
        const consent = await client.query<{ id: string }>(
          `INSERT INTO consent_record
             (tenant_id, branch_id, family_id, given_by_user_id, given_by_label, purpose,
              consent_text_id, subject_name, ip, user_agent)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, 'school_link', $5, $6, $7, $8)
           RETURNING id`,
          [
            family.branch_id,
            family.id,
            userId,
            family.full_name,
            pre.text?.id,
            school.studentName,
            device.ip ?? null,
            device.userAgent ?? null,
          ],
        );
        const consentId = consent.rows[0]?.id as string;
        audit({
          action: 'consent.given',
          entityType: 'consent_record',
          entityId: consentId,
          branchId: family.branch_id,
          summary: `${family.full_name} consented to linking ${school.studentName} at ${school.schoolName} (text ${pre.text?.version})`,
        });

        const { rows } = await client.query<FamilyLinkRow>(
          `INSERT INTO family_school_link
             (tenant_id, branch_id, family_id, learner_id, consent_id, school_tenant_id,
              school_name, school_slug, school_link_id, school_student_id, student_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, school_name, school_slug, student_label, learner_id, linked_at,
                     unlinked_at, unlinked_by_side`,
          [
            family.branch_id,
            family.id,
            body.learnerId ?? null,
            consentId,
            school.tenantId,
            school.schoolName,
            school.schoolSlug,
            school.linkId,
            school.studentId,
            school.studentName,
          ],
        );
        const link = rows[0] as FamilyLinkRow;
        audit({
          action: 'family_link.created',
          entityType: 'family_school_link',
          entityId: link.id,
          branchId: family.branch_id,
          summary: `Linked to ${school.studentName} at ${school.schoolName}`,
          after: toSchoolLink(link),
        });
        return toSchoolLink(link);
      });
    } catch (error) {
      // No family record means the family could neither see nor end this
      // link, so the school side must not be left standing.
      this.logger.error(`Family side of link ${school.linkId} failed; ending the school side.`);
      await this.db
        .mutateAsTenant(this.schoolContext(school.tenantId, school.userId, label, device), (client, audit) =>
          this.endSchoolSide(client, audit, {
            linkId: school.linkId,
            side: 'family',
            label,
            reason: 'The family’s record of the link could not be written.',
          }),
        )
        .catch((undo: unknown) =>
          this.logger.error(`Could not end school link ${school.linkId}: ${(undo as Error).message}`),
        );
      throw error;
    }
  }

  /** The family's links, live and ended. */
  async familyLinks(userId: string): Promise<SchoolLinkDto[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<FamilyLinkRow>(
        `SELECT l.id, l.school_name, l.school_slug, l.student_label, l.learner_id, l.linked_at,
                l.unlinked_at, l.unlinked_by_side
           FROM family_school_link l JOIN family f ON f.id = l.family_id
          WHERE f.owner_user_id = $1
          ORDER BY l.linked_at DESC`,
        [userId],
      );
      return rows.map(toSchoolLink);
    });
  }

  /** The family ends a link: the school side first, then its own view. */
  async unlinkByFamily(userId: string, linkId: string, reason: string | undefined, device: DeviceInfo): Promise<void> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        school_tenant_id: string;
        school_link_id: string;
        unlinked_at: Date | null;
        full_name: string;
      }>(
        `SELECT l.school_tenant_id, l.school_link_id, l.unlinked_at, u.full_name
           FROM family_school_link l
           JOIN family f ON f.id = l.family_id
           JOIN app_user u ON u.id = f.owner_user_id
          WHERE l.id = $1 AND f.owner_user_id = $2`,
        [linkId, userId],
      );
      return rows[0];
    });
    // Another family's link and no link at all are the same answer.
    if (!row) throw new NotFoundException('No such link in this family.');
    if (row.unlinked_at) return;

    const label = `${row.full_name} (open learning)`;
    const schoolUser = await this.db.withTenant(row.school_tenant_id, async (client) => {
      const { rows } = await client.query<{ user_id: string }>(
        'SELECT user_id FROM guardian_link WHERE id = $1',
        [row.school_link_id],
      );
      return rows[0]?.user_id;
    });

    try {
      await this.db.mutateAsTenant(this.schoolContext(row.school_tenant_id, schoolUser, label, device), (client, audit) =>
        this.endSchoolSide(client, audit, { linkId: row.school_link_id, side: 'family', label, reason }),
      );
    } catch (error) {
      // The school ended it first. The family's view is all that is left.
      if (!(error instanceof NothingToEnd)) throw error;
    }

    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string; branch_id: string }>(
        `UPDATE family_school_link SET unlinked_at = now(), unlinked_by_side = 'family'
          WHERE id = $1 AND unlinked_at IS NULL RETURNING id, branch_id`,
        [linkId],
      );
      audit({
        action: 'family_link.ended',
        entityType: 'family_school_link',
        entityId: linkId,
        branchId: rows[0]?.branch_id,
        reason: reason?.trim() || undefined,
        summary: 'Link ended by the family',
      });
    });
  }

  // ================================================================ shared

  /** The context a family's act inside a school runs under. */
  private schoolContext(
    tenantId: string,
    schoolUserId: string | undefined,
    label: string,
    device: DeviceInfo,
  ): RequestContext {
    return {
      tenantId,
      userId: schoolUserId,
      actorLabel: label,
      actorRole: PARENT_ROLE_KEY,
      ip: device.ip,
      requestId: currentRequestId(),
    };
  }

  /**
   * Consumes a code and links its student to this parent, inside the school.
   *
   * Throws LinkRefused for every reason the code does not work, before writing
   * anything - the transaction rolls back, the code stays as it was, and the
   * caller hears only that it was not valid.
   */
  private async linkSchoolSide(
    openTenantId: string,
    family: { id: string; full_name: string; phone: string },
    label: string,
    body: LinkToSchoolDto,
    device: DeviceInfo,
  ): Promise<{
    tenantId: string;
    schoolName: string;
    schoolSlug: string;
    linkId: string;
    studentId: string;
    studentName: string;
    userId: string;
  }> {
    const normalised = normaliseLinkCode(body.code);
    if (!normalised) throw new LinkRefused('not the shape of a code');

    const tenantId = await this.db.resolveTenantBySlug(body.schoolSlug);
    if (!tenantId) throw new LinkRefused('no such school');
    if (tenantId === openTenantId) throw new LinkRefused('the open tenant is not a school');

    // Read before the write, so the audit trail names the person who acted:
    // the school's existing user for this phone, or the id the new one will
    // be given.
    const school = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ kind: string; name: string; slug: string }>(
        'SELECT kind, name, slug FROM tenant',
      );
      const person = await client.query<{ id: string }>(
        `SELECT coalesce((SELECT id FROM app_user WHERE phone = $1), uuid_generate_v7()) AS id`,
        [family.phone],
      );
      return { tenant: rows[0], userId: person.rows[0]?.id as string };
    });
    if (school.tenant?.kind !== 'school') throw new LinkRefused('not a school');
    const { name: schoolName, slug: schoolSlug } = school.tenant;

    return this.db.mutateAsTenant(this.schoolContext(tenantId, school.userId, label, device), async (client, audit) => {
      const code = await client.query<{ id: string; student_id: string; for_phone: string | null }>(
        `SELECT id, student_id, for_phone FROM guardian_link_code
          WHERE code_hash = $1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > now()
          FOR UPDATE`,
        [hashLinkCode(normalised)],
      );
      const live = code.rows[0];
      if (!live) throw new LinkRefused('no live code with that value at this school');
      if (live.for_phone && live.for_phone !== family.phone) {
        throw new LinkRefused('the code was issued for another phone number');
      }

      const student = await client.query<{ full_name: string; branch_id: string }>(
        'SELECT full_name, branch_id FROM student WHERE id = $1',
        [live.student_id],
      );
      const child = student.rows[0];
      if (!child) throw new LinkRefused('the code’s student no longer exists');

      // The school's person for this phone, or a new one. Never a second.
      const existing = await client.query<{ id: string; status: string }>(
        'SELECT id, status FROM app_user WHERE phone = $1',
        [family.phone],
      );
      let parentId = existing.rows[0]?.id;
      if (existing.rows[0]?.status === 'disabled') {
        throw new LinkRefused('this phone’s account at the school is disabled');
      }
      if (!parentId) {
        const created = await client.query<{ id: string }>(
          `INSERT INTO app_user (id, tenant_id, full_name, phone, status)
           VALUES ($1, app_current_tenant_id(), $2, $3, 'active') RETURNING id`,
          [school.userId, family.full_name, family.phone],
        );
        const createdId = created.rows[0]?.id;
        if (!createdId) throw new Error(`Creating the parent for ${family.phone} returned no row.`);
        parentId = createdId;
        audit({
          action: 'app_user.created',
          entityType: 'app_user',
          entityId: parentId,
          summary: `Parent account for ${family.phone}, created by a family link`,
          after: { id: parentId, fullName: family.full_name, phone: family.phone },
        });
      }

      const already = await client.query(
        'SELECT 1 FROM guardian_link WHERE student_id = $1 AND user_id = $2 AND unlinked_at IS NULL',
        [live.student_id, parentId],
      );
      if (already.rowCount) throw new ConflictException('This child is already linked to this account.');

      const role = await client.query<{ id: string }>('SELECT id FROM role WHERE key = $1', [PARENT_ROLE_KEY]);
      const roleId = role.rows[0]?.id;
      if (!roleId) {
        throw new ConflictException('This school has no parent role to grant. Ask the school to restore it.');
      }

      const grant = await client.query<{ id: string }>(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
         VALUES (app_current_tenant_id(), $1, $2, $3, '{"own_children": true}'::jsonb)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [parentId, roleId, child.branch_id],
      );
      const grantId = grant.rows[0]?.id ?? null;
      if (grantId) {
        audit({
          action: 'role_grant.created',
          entityType: 'role_grant',
          entityId: grantId,
          branchId: child.branch_id,
          summary: `Parent role, own children only, granted by a family link`,
        });
      }

      const guardian = await client.query(
        `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
         VALUES (app_current_tenant_id(), $1, $2, $3)
         ON CONFLICT (student_id, user_id) DO NOTHING`,
        [live.student_id, parentId, body.relationship.trim()],
      );
      const guardianCreated = (guardian.rowCount ?? 0) > 0;
      if (guardianCreated) {
        audit({
          action: 'student_guardian.created',
          entityType: 'student',
          entityId: live.student_id,
          branchId: child.branch_id,
          summary: `${family.full_name} added as ${body.relationship.trim()} of ${child.full_name} by a family link`,
        });
        // A guardian observes their child's course discussions, seated by
        // 0052's trigger on student_guardian; this records it beside the link.
        await recordDiscussionSeats(
          client,
          audit,
          { entityType: 'student', entityId: live.student_id, branchId: child.branch_id },
          'a family link',
        );
      }

      const link = await client.query<{ id: string }>(
        `INSERT INTO guardian_link
           (tenant_id, branch_id, student_id, user_id, code_id, family_ref, family_label,
            relationship, guardian_created, role_grant_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          child.branch_id,
          live.student_id,
          parentId,
          live.id,
          family.id,
          family.full_name,
          body.relationship.trim(),
          guardianCreated,
          grantId,
        ],
      );
      const linkId = link.rows[0]?.id as string;

      // Spent only now, after the link that spends it: the trigger on
      // guardian_link refuses a code that is already consumed.
      await client.query('UPDATE guardian_link_code SET consumed_at = now() WHERE id = $1', [live.id]);

      audit({
        action: 'guardian_link.created',
        entityType: 'guardian_link',
        entityId: linkId,
        branchId: child.branch_id,
        summary: `${family.full_name} linked to ${child.full_name} from open learning`,
        after: {
          id: linkId,
          studentId: live.student_id,
          userId: parentId,
          codeId: live.id,
          guardianCreated,
          roleGrantId: grantId,
        },
      });

      return {
        tenantId,
        schoolName,
        schoolSlug,
        linkId,
        studentId: live.student_id,
        studentName: child.full_name,
        userId: parentId,
      };
    });
  }

  /**
   * Ends one link inside the school, removing exactly what it added.
   *
   * Throws NothingToEnd when there is no live link by that id (and student,
   * when one is named) - already ended, or never this school's.
   */
  private async endSchoolSide(
    client: PoolClient,
    audit: AuditRecorder,
    args: { linkId: string; studentId?: string; side: Side; label: string; reason: string | undefined },
  ): Promise<{ schoolName: string }> {
    const { rows } = await client.query<SchoolLinkRow>(
      `SELECT id, student_id, user_id, branch_id, family_ref, role_grant_id, guardian_created
         FROM guardian_link
        WHERE id = $1 AND ($2::uuid IS NULL OR student_id = $2) AND unlinked_at IS NULL
        FOR UPDATE`,
      [args.linkId, args.studentId ?? null],
    );
    const link = rows[0];
    if (!link) throw new NothingToEnd();

    if (link.guardian_created) {
      await client.query('DELETE FROM student_guardian WHERE student_id = $1 AND user_id = $2', [
        link.student_id,
        link.user_id,
      ]);
      audit({
        action: 'student_guardian.removed',
        entityType: 'student',
        entityId: link.student_id,
        branchId: link.branch_id,
        summary: 'Guardian added by a family link removed with the link',
      });
      // And their observer seats in the child's course discussions with it.
      await recordDiscussionSeats(
        client,
        audit,
        { entityType: 'student', entityId: link.student_id, branchId: link.branch_id },
        'a family link ended',
      );
    }

    if (link.role_grant_id) {
      // Another live link of this parent's at this campus was made while this
      // grant existed, so it wrote none of its own and leans on this one.
      const heir = await client.query<{ id: string }>(
        `SELECT id FROM guardian_link
          WHERE user_id = $1 AND branch_id = $2 AND id <> $3 AND unlinked_at IS NULL
          ORDER BY linked_at LIMIT 1`,
        [link.user_id, link.branch_id, link.id],
      );
      const heirId = heir.rows[0]?.id;
      if (heirId) {
        await client.query('UPDATE guardian_link SET role_grant_id = $2 WHERE id = $1', [
          heirId,
          link.role_grant_id,
        ]);
      } else {
        await client.query('DELETE FROM role_grant WHERE id = $1', [link.role_grant_id]);
        audit({
          action: 'role_grant.revoked',
          entityType: 'role_grant',
          entityId: link.role_grant_id,
          branchId: link.branch_id,
          summary: 'Parent role granted by a family link revoked with the link',
        });
      }
    }

    await client.query(
      `UPDATE guardian_link
          SET unlinked_at = now(), unlinked_by_side = $2, unlinked_by_label = $3, unlink_reason = $4
        WHERE id = $1`,
      [link.id, args.side, args.label, args.reason?.trim() || null],
    );

    // A parent left with no grant here has nothing to sign in for, and a
    // session they already hold should not outlive the reason it existed.
    const left = await client.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM role_grant WHERE user_id = $1',
      [link.user_id],
    );
    if ((left.rows[0]?.n ?? 0) === 0) {
      await client.query(
        `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'family_unlinked'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [link.user_id],
      );
    }

    audit({
      action: 'guardian_link.ended',
      entityType: 'guardian_link',
      entityId: link.id,
      branchId: link.branch_id,
      reason: args.reason?.trim() || undefined,
      summary: `Family link ended by the ${args.side}`,
    });

    const school = await client.query<{ name: string }>('SELECT name FROM tenant');
    return { schoolName: school.rows[0]?.name ?? 'The school' };
  }

  /** Marks the family's view of a school link ended, from the school's side. */
  private async endFamilySide(
    schoolTenantId: string,
    schoolLinkId: string,
    side: Side,
    label: string,
    reason: string | undefined,
  ): Promise<void> {
    const { tenantId } = await this.open.ids();
    try {
      await this.db.mutateAsTenant({ tenantId, actorLabel: label, requestId: currentRequestId() }, async (client, audit) => {
        const { rows } = await client.query<{ id: string; branch_id: string }>(
          `UPDATE family_school_link SET unlinked_at = now(), unlinked_by_side = $3
            WHERE school_tenant_id = $1 AND school_link_id = $2 AND unlinked_at IS NULL
            RETURNING id, branch_id`,
          [schoolTenantId, schoolLinkId, side],
        );
        const row = rows[0];
        if (!row) throw new NothingToEnd();
        audit({
          action: 'family_link.ended',
          entityType: 'family_school_link',
          entityId: row.id,
          branchId: row.branch_id,
          reason: reason?.trim() || undefined,
          summary: `Link ended by ${label}`,
        });
      });
    } catch (error) {
      if (!(error instanceof NothingToEnd)) throw error;
    }
  }
}
