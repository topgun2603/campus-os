import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { ScopeService } from '../authz/scope.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import { NotificationsService } from '../notifications/notifications.service';
import { SmsService } from '../sms/sms.service';
import { render } from '../sms/render';
import { APP_WELCOME, PUPIL_LOGIN_NOTICE } from '../sms/templates';
import type { KnownTemplate } from '../sms/templates';
import { toE164 } from './phone';
import type {
  BulkGuardianAccess,
  BulkGuardianResult,
  GrantGuardianAccess,
  GuardianAccess,
  GuardianAccessList,
  GuardianGrantResult,
  GuardianRemoval,
  PupilLogin,
  PupilLoginRemoval,
  SetPupilLogin,
  SetStaffLoginPhone,
  StaffLogin,
  WelcomeOutcome,
} from './app-access.dto';

/**
 * Turning the people a school already has on record into app logins.
 *
 * The mobile apps sign in by phone and a one-time code, and a parent reaches
 * their children through `student_guardian`, which needs an `app_user`. Until
 * this, only the demo seed made either. Three rules hold everywhere below:
 *
 * **A login is found by phone within this school, never across schools.**
 * Row level security makes the lookup unable to see another tenant's users,
 * so a parent with children at two schools on this platform has two logins -
 * the same rule 0001 states for staff who work at two schools.
 *
 * **The parent role is granted narrowed to their own children.** A grant
 * with no scope reaches the whole campus; `own_children` is what makes it a
 * parent's grant. An existing parent grant without it is narrowed, not left.
 *
 * **Removing access removes all of it.** The last child unlinked takes the
 * parent grant with it, and - when nothing else is held here - the sessions.
 */

/** The preset role a guardian is given. School-authored like every role; its key is stable. */
const PARENT_ROLE_KEY = 'parent';
const OWN_CHILDREN_SCOPE = { own_children: true } as const;
const OWN_CHILDREN = JSON.stringify(OWN_CHILDREN_SCOPE);

/** The preset a pupil is given, narrowed to their own record (S3-API-15). */
const PUPIL_ROLE_KEY = 'pupil';
const OWN_RECORD_SCOPE = { own_record: true } as const;
const OWN_RECORD = JSON.stringify(OWN_RECORD_SCOPE);

/**
 * The youngest pupil a school may give a login of their own. Below it a
 * child's learning is their parent's to record, through the parent app.
 * Thirteen is the age app stores and most services set for an account of
 * one's own; a pupil whose date of birth is not on record is refused rather
 * than assumed old enough. Owner question D (pupil login age).
 */
const PUPIL_MIN_AGE = 13;

type Audience = 'parent' | 'staff' | 'pupil';

const APP_URLS: Record<Audience, { env: string; id: string }> = {
  parent: { env: 'PARENT_APP_URL', id: 'parent' },
  staff: { env: 'TEACHER_APP_URL', id: 'teacher' },
  pupil: { env: 'STUDENT_APP_URL', id: 'student' },
};

/** Where each audience downloads its app. Overridable per deployment. */
const appLink = (audience: Audience): string =>
  process.env[APP_URLS[audience].env] ??
  `https://play.google.com/store/apps/details?id=in.aischool.${APP_URLS[audience].id}`;

class DisabledLogin extends Error {}
/** The number is a pupil's own login: it is never also a parent's or a teacher's. */
class PupilsOwnLogin extends Error {}

const PUPILS_OWN_LOGIN =
  'That number is a pupil’s own login at this school. A pupil’s login is never also a ' +
  'parent’s or a teacher’s: use a different number, or remove the pupil’s login first.';

interface LinkOutcome {
  userId: string;
  userCreated: boolean;
  linked: boolean;
}

@Injectable()
export class AppAccessService {
  private readonly logger = new Logger(AppAccessService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly sms: SmsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------ guardians

  async list(tenantId: string, studentId: string): Promise<GuardianAccessList> {
    return this.db.withTenant(tenantId, async (client) => {
      const guardians = await this.guardiansOf(client, studentId);

      const { rows } = await client.query<{ guardian_name: string; guardian_phone: string | null }>(
        'SELECT guardian_name, guardian_phone FROM admission_application WHERE student_id = $1',
        [studentId],
      );
      const application = rows[0];
      let suggested: GuardianAccessList['suggested'] = null;
      if (application) {
        const phone = toE164(application.guardian_phone);
        const taken = phone !== null && guardians.some((g) => g.phone === phone);
        if (!taken) {
          suggested = { fullName: application.guardian_name, phone, source: 'admission' };
        }
      }
      return { guardians, suggested };
    });
  }

  async grant(
    tenantId: string,
    actorId: string,
    studentId: string,
    body: GrantGuardianAccess,
  ): Promise<GuardianGrantResult> {
    const phone = toE164(body.phone);
    if (!phone) {
      throw new BadRequestException(
        `${body.phone} is not a mobile number. Ten digits, with or without +91.`,
      );
    }

    const outcome = await this.db.mutate(async (client, audit) => {
      const student = await this.student(client, studentId);
      const parentRole = await this.parentRole(client);
      // A grant that finds everything already in place changes nothing, and
      // says so - the request is still on the record.
      let wrote = false;
      const record: AuditRecorder = (event) => {
        wrote = true;
        audit(event);
      };
      try {
        const linked = await this.link(client, record, {
          student,
          parentRoleId: parentRole,
          actorId,
          fullName: body.fullName.trim(),
          phone,
          relationship: body.relationship.trim(),
          isPrimary: body.isPrimary,
        });
        if (!wrote) {
          audit({
            action: 'student_guardian.confirmed',
            entityType: 'student_guardian',
            entityId: student.id,
            branchId: student.branch_id,
            summary: `App access to ${student.full_name} already in place`,
          });
        }
        return linked;
      } catch (error) {
        if (error instanceof DisabledLogin) {
          throw new ConflictException(
            'That number belongs to a login this school has disabled. Re-enable it first.',
          );
        }
        if (error instanceof PupilsOwnLogin) throw new ConflictException(PUPILS_OWN_LOGIN);
        throw error;
      }
    });

    const welcome =
      body.sendWelcome === false
        ? skipped()
        : await this.welcome(outcome.userId, phone, body.fullName.trim(), 'parent', `app-welcome:${outcome.userId}:${Date.now()}`);

    const guardian = await this.db.withTenant(tenantId, async (client) =>
      (await this.guardiansOf(client, studentId)).find((g) => g.userId === outcome.userId),
    );
    if (!guardian) throw new NotFoundException('The guardian could not be read back.');

    return { guardian, userCreated: outcome.userCreated, linked: outcome.linked, welcome };
  }

  async remove(studentId: string, userId: string): Promise<GuardianRemoval> {
    return this.db.mutate(async (client, audit) => {
      const student = await this.student(client, studentId);
      const { rows: gone } = await client.query<{ relationship: string; is_primary: boolean }>(
        `DELETE FROM student_guardian WHERE student_id = $1 AND user_id = $2
         RETURNING relationship, is_primary`,
        [studentId, userId],
      );
      if (!gone[0]) throw new NotFoundException('That person is not a guardian of this student.');

      audit({
        action: 'student_guardian.unlinked',
        entityType: 'student_guardian',
        entityId: studentId,
        branchId: student.branch_id,
        summary: `App access to ${student.full_name} removed`,
        before: { userId, relationship: gone[0].relationship, isPrimary: gone[0].is_primary },
      });

      // A guardian observes their child's course discussions; 0052's trigger
      // on student_guardian ends that seat with the link, and this puts it on
      // the record beside it.
      await recordDiscussionSeats(
        client,
        audit,
        { entityType: 'student', entityId: studentId, branchId: student.branch_id },
        'a guardian removed',
      );

      // Which campuses they still have a child at. A parent grant is per
      // campus, so a grant at a campus with no child left goes too.
      const { rows: remaining } = await client.query<{ branch_id: string }>(
        `SELECT DISTINCT s.branch_id FROM student_guardian sg
           JOIN student s ON s.id = sg.student_id
          WHERE sg.user_id = $1`,
        [userId],
      );
      const keep = remaining.map((r) => r.branch_id);
      const parentAccessRevoked = keep.length === 0;

      const { rows: revoked } = await client.query<{ id: string; branch_id: string | null }>(
        `DELETE FROM role_grant g USING role r
          WHERE g.role_id = r.id AND r.key = $2 AND g.user_id = $1
            AND ($3::boolean OR (g.branch_id IS NOT NULL AND NOT g.branch_id = ANY($4::uuid[])))
         RETURNING g.id, g.branch_id`,
        [userId, PARENT_ROLE_KEY, parentAccessRevoked, keep],
      );
      for (const grant of revoked) {
        audit({
          action: 'role_grant.revoked',
          entityType: 'role_grant',
          entityId: grant.id,
          branchId: grant.branch_id ?? undefined,
          summary: 'Parent role revoked: no child left at this campus',
          before: { userId, role: PARENT_ROLE_KEY, scope: OWN_CHILDREN_SCOPE },
        });
      }

      let sessionsRevoked = false;
      if (parentAccessRevoked) {
        // Only somebody left holding nothing is signed out. A teacher who was
        // also a parent keeps the sessions their staff role is using.
        const { rows: held } = await client.query<{ count: string }>(
          'SELECT count(*) FROM role_grant WHERE user_id = $1',
          [userId],
        );
        if (Number(held[0]?.count ?? 0) === 0) {
          const ended = await client.query(
            `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'access_removed'
              WHERE user_id = $1 AND revoked_at IS NULL`,
            [userId],
          );
          sessionsRevoked = true;
          audit({
            action: 'auth.sessions_revoked',
            entityType: 'app_user',
            entityId: userId,
            summary: `App access removed; ${ended.rowCount ?? 0} session(s) ended`,
          });
        }
      }

      return { removed: true, parentAccessRevoked, sessionsRevoked };
    });
  }

  async resendWelcome(tenantId: string, studentId: string, userId: string): Promise<WelcomeOutcome> {
    const guardian = await this.db.withTenant(tenantId, async (client) =>
      (await this.guardiansOf(client, studentId)).find((g) => g.userId === userId),
    );
    if (!guardian) throw new NotFoundException('That person is not a guardian of this student.');
    if (!guardian.phone) {
      throw new UnprocessableEntityException('This login has no phone number to send to.');
    }
    if (guardian.appStatus === 'disabled') {
      throw new ConflictException('This login is disabled. Re-enable it before welcoming them.');
    }
    return this.welcome(userId, guardian.phone, guardian.fullName, 'parent', `app-welcome:${userId}:${Date.now()}`);
  }

  /**
   * Every guardian on the roster with a phone, in one transaction.
   *
   * The roster's guardian is the one on the child's admission: that is where
   * the school wrote the name and number down. A child with no application
   * - an imported roll, a direct admission - has no number to use and is
   * counted as skipped rather than guessed at.
   *
   * Idempotent: a second run links nothing new and sends nothing, because a
   * number already linked is counted as existing and only a login made by
   * this run is welcomed, under a key a re-run would repeat.
   */
  async bulk(tenantId: string, actorId: string, body: BulkGuardianAccess): Promise<BulkGuardianResult> {
    const reach = await this.scope.studentScope(tenantId, actorId);
    const filter = this.scope.studentFilter(reach, actorId, 's');

    const result = await this.db.mutate(async (client, audit) => {
      const parentRoleId = await this.parentRole(client);

      const params: unknown[] = [...filter.params];
      const where = [filter.sql, "s.status IN ('enrolled', 'suspended')"];
      if (body.classId) {
        params.push(body.classId);
        where.push(`sec.class_id = $${params.length}`);
      }
      if (body.sectionId) {
        params.push(body.sectionId);
        where.push(`s.section_id = $${params.length}`);
      }

      const { rows: roster } = await client.query<{
        id: string;
        branch_id: string;
        full_name: string;
        guardian_name: string | null;
        guardian_phone: string | null;
      }>(
        `SELECT s.id, s.branch_id, s.full_name, a.guardian_name, a.guardian_phone
           FROM student s
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN admission_application a ON a.student_id = s.id
          WHERE ${where.join(' AND ')}
          ORDER BY s.admission_no`,
        params,
      );

      const counts = {
        created: 0,
        linked: 0,
        existing: 0,
        skippedNoPhone: 0,
        skippedDisabled: 0,
        skippedPupilLogin: 0,
      };
      const fresh = new Map<string, { phone: string; name: string }>();

      for (const row of roster) {
        const phone = toE164(row.guardian_phone);
        if (!phone || !row.guardian_name?.trim()) {
          counts.skippedNoPhone += 1;
          continue;
        }
        try {
          const outcome = await this.link(client, audit, {
            student: row,
            parentRoleId,
            actorId,
            fullName: row.guardian_name.trim(),
            phone,
            relationship: 'Guardian',
            isPrimary: undefined,
            keepExisting: true,
          });
          if (outcome.userCreated) {
            counts.created += 1;
            fresh.set(outcome.userId, { phone, name: row.guardian_name.trim() });
          } else if (outcome.linked) counts.linked += 1;
          else counts.existing += 1;
        } catch (error) {
          if (error instanceof DisabledLogin) counts.skippedDisabled += 1;
          else if (error instanceof PupilsOwnLogin) counts.skippedPupilLogin += 1;
          else throw error;
        }
      }

      audit({
        action: 'guardian_access.bulk_granted',
        entityType: 'student_guardian',
        summary:
          `App access for ${roster.length} pupil(s): ${counts.created} new, ${counts.linked} linked, ` +
          `${counts.existing} already, ${counts.skippedNoPhone} without a phone`,
        after: { classId: body.classId ?? null, sectionId: body.sectionId ?? null, ...counts },
      });

      return { students: roster.length, ...counts, fresh };
    });

    let welcomed = 0;
    if (body.sendWelcome !== false) {
      for (const [userId, who] of result.fresh) {
        // One key per login, so a re-run - or a crash and a retry - cannot
        // welcome anybody twice.
        const sent = await this.welcome(userId, who.phone, who.name, 'parent', `app-welcome:${userId}`);
        if (sent.status === 'sent') welcomed += 1;
      }
    }

    const { fresh: _fresh, ...counts } = result;
    return { ...counts, welcomed };
  }

  // ---------------------------------------------------------------- staff

  async staffLogin(tenantId: string, staffId: string): Promise<StaffLogin> {
    return this.db.withTenant(tenantId, async (client) => {
      const row = await this.staffRow(client, staffId);
      return toStaffLogin(row, false, skipped());
    });
  }

  /**
   * Gives a member of staff the phone they sign in to the teacher app with.
   *
   * A staff record with a login has that login's phone set. One with none is
   * linked to the login that already has this number - somebody who was a
   * parent here first - or given a new one. A number that is somebody
   * else's login is refused: one number is one person.
   */
  async setStaffPhone(
    tenantId: string,
    staffId: string,
    body: SetStaffLoginPhone,
  ): Promise<StaffLogin> {
    const phone = toE164(body.phone);
    if (!phone) {
      throw new BadRequestException(
        `${body.phone} is not a mobile number. Ten digits, with or without +91.`,
      );
    }

    const outcome = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        branch_id: string;
        full_name: string;
        user_id: string | null;
        phone: string | null;
      }>(
        `SELECT s.id, s.branch_id, s.full_name, s.user_id, u.phone
           FROM staff s LEFT JOIN app_user u ON u.id = s.user_id
          WHERE s.id = $1
          FOR UPDATE OF s`,
        [staffId],
      );
      const staff = rows[0];
      if (!staff) throw new NotFoundException('No such member of staff.');

      const { rows: holders } = await client.query<{ id: string; status: string }>(
        'SELECT id, status FROM app_user WHERE phone = $1',
        [phone],
      );
      const holder = holders[0];

      if (holder && holder.id !== staff.user_id && (await isPupilLogin(client, holder.id))) {
        throw new ConflictException(PUPILS_OWN_LOGIN);
      }

      if (staff.user_id) {
        if (holder && holder.id !== staff.user_id) {
          throw new ConflictException(
            'That number is already the login of somebody else at this school.',
          );
        }
        if (staff.phone !== phone) {
          await client.query('UPDATE app_user SET phone = $2 WHERE id = $1', [staff.user_id, phone]);
          if (staff.phone) {
            // Whoever signed in with the old number is not necessarily this
            // person - that is usually why it is being corrected.
            await client.query(
              `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'phone_changed'
                WHERE user_id = $1 AND method = 'otp' AND revoked_at IS NULL`,
              [staff.user_id],
            );
          }
          audit({
            action: 'app_user.phone_set',
            entityType: 'app_user',
            entityId: staff.user_id,
            branchId: staff.branch_id,
            summary: `Login phone for ${staff.full_name} set`,
            before: { phone: staff.phone },
            after: { phone },
          });
        } else {
          audit({
            action: 'app_user.phone_confirmed',
            entityType: 'app_user',
            entityId: staff.user_id,
            branchId: staff.branch_id,
            summary: `Login phone for ${staff.full_name} confirmed unchanged`,
          });
        }
        return { userId: staff.user_id, created: false };
      }

      let userId: string;
      let created = false;
      if (holder) {
        if (holder.status === 'disabled') {
          throw new ConflictException(
            'That number belongs to a login this school has disabled. Re-enable it first.',
          );
        }
        const { rows: other } = await client.query<{ id: string }>(
          'SELECT id FROM staff WHERE user_id = $1',
          [holder.id],
        );
        if (other[0]) {
          throw new ConflictException('That number is already the login of another member of staff.');
        }
        userId = holder.id;
      } else {
        userId = await this.createUser(client, audit, staff.full_name, phone, staff.branch_id);
        created = true;
      }

      await client.query('UPDATE staff SET user_id = $2 WHERE id = $1', [staffId, userId]);
      audit({
        action: 'staff.login_linked',
        entityType: 'staff',
        entityId: staffId,
        branchId: staff.branch_id,
        summary: `${staff.full_name} can sign in with ${phone}`,
        before: { userId: null },
        after: { userId, phone },
      });
      return { userId, created };
    });

    const welcome =
      body.sendWelcome === false
        ? skipped()
        : await this.welcome(
            outcome.userId,
            phone,
            await this.db.withTenant(tenantId, async (c) => (await this.staffRow(c, staffId)).full_name),
            'staff',
            `app-welcome:${outcome.userId}:${Date.now()}`,
          );

    return this.db.withTenant(tenantId, async (client) =>
      toStaffLogin(await this.staffRow(client, staffId), outcome.created, welcome),
    );
  }

  // --------------------------------------------------------------- pupils

  async pupilLogin(tenantId: string, studentId: string): Promise<PupilLogin> {
    return this.db.withTenant(tenantId, async (client) =>
      toPupilLogin(await this.pupilRow(client, studentId), false, skipped()),
    );
  }

  /**
   * Gives a pupil a login of their own, from their student record (S3-API-23).
   *
   * The way S3-API-13 gives a parent theirs, with the rules a child's login
   * needs on top. The login is the pupil's alone: a number that is already
   * somebody's login here - a parent's, a teacher's, another pupil's - is
   * refused, because the pupil would sign in holding that person's grants.
   * The only login reused is one that is nobody's any more (a pupil's own,
   * after it was removed). The grant is the pupil preset at the child's
   * campus narrowed to `own_record`; without the scope it would reach the
   * campus. A pupil must be enrolled, and old enough by the date of birth on
   * record - an unknown date of birth is refused, not assumed.
   */
  async setPupilLogin(
    tenantId: string,
    actorId: string,
    studentId: string,
    body: SetPupilLogin,
  ): Promise<PupilLogin> {
    const phone = toE164(body.phone);
    if (!phone) {
      throw new BadRequestException(
        `${body.phone} is not a mobile number. Ten digits, with or without +91.`,
      );
    }

    const outcome = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{
          id: string;
          branch_id: string;
          full_name: string;
          status: string;
          user_id: string | null;
          phone: string | null;
          user_status: string | null;
          has_birth_date: boolean;
          old_enough: boolean;
        }>(
          `SELECT s.id, s.branch_id, s.full_name, s.status, s.user_id, u.phone,
                  u.status AS user_status,
                  s.date_of_birth IS NOT NULL AS has_birth_date,
                  coalesce(s.date_of_birth <= ((now() AT TIME ZONE 'Asia/Kolkata')::date
                                               - make_interval(years => $2))::date, false)
                    AS old_enough
             FROM student s LEFT JOIN app_user u ON u.id = s.user_id
            WHERE s.id = $1
            FOR UPDATE OF s`,
          [studentId, PUPIL_MIN_AGE],
        );
        const student = rows[0];
        if (!student) throw new NotFoundException('No such student.');
        if (student.status !== 'enrolled') {
          throw new UnprocessableEntityException(
            `${student.full_name} is ${student.status}, not enrolled. Only a current pupil is given a login.`,
          );
        }
        if (!student.has_birth_date) {
          throw new UnprocessableEntityException(
            `${student.full_name} has no date of birth on record, so their age cannot be checked. ` +
              'Add it to the student record first.',
          );
        }
        if (!student.old_enough) {
          throw new UnprocessableEntityException(
            `A pupil must be at least ${PUPIL_MIN_AGE} to have a login of their own. ` +
              'Younger children use the app through their parent’s login.',
          );
        }
        const pupilRoleId = await this.pupilRole(client);

        let wrote = false;
        const record: AuditRecorder = (event) => {
          wrote = true;
          audit(event);
        };

        const { rows: holders } = await client.query<{ id: string; status: string }>(
          'SELECT id, status FROM app_user WHERE phone = $1',
          [phone],
        );
        const holder = holders[0];

        let told: GuardianToTell[] = [];
        let userId: string;
        let created = false;
        if (student.user_id) {
          if (student.user_status === 'disabled') {
            throw new ConflictException('This pupil’s login is disabled. Re-enable it first.');
          }
          if (holder && holder.id !== student.user_id) {
            throw new ConflictException(
              'That number is already the login of somebody else at this school. ' +
                'A pupil’s login is their own.',
            );
          }
          userId = student.user_id;
          if (student.phone !== phone) {
            await client.query('UPDATE app_user SET phone = $2 WHERE id = $1', [userId, phone]);
            if (student.phone) {
              // Whoever signed in with the old number is not necessarily this
              // child - that is usually why it is being corrected.
              await client.query(
                `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'phone_changed'
                  WHERE user_id = $1 AND method = 'otp' AND revoked_at IS NULL`,
                [userId],
              );
            }
            record({
              action: 'app_user.phone_set',
              entityType: 'app_user',
              entityId: userId,
              branchId: student.branch_id,
              summary: `Login phone for ${student.full_name} set`,
              before: { phone: student.phone },
              after: { phone },
            });
          }
        } else {
          if (holder) {
            if (holder.status === 'disabled') {
              throw new ConflictException(
                'That number belongs to a login this school has disabled. Re-enable it first.',
              );
            }
            const taken = await attachments(client, holder.id);
            if (taken) {
              throw new ConflictException(
                `That number is already the login of ${taken} at this school. ` +
                  'A pupil’s login is their own: use the pupil’s own number.',
              );
            }
            userId = holder.id;
          } else {
            userId = await this.createUser(client, record, student.full_name, phone, student.branch_id);
            created = true;
          }
          await client.query('UPDATE student SET user_id = $2 WHERE id = $1', [studentId, userId]);
          record({
            action: 'student.login_linked',
            entityType: 'student',
            entityId: studentId,
            branchId: student.branch_id,
            summary: `${student.full_name} can sign in with ${phone}`,
            before: { userId: null },
            after: { userId, phone },
          });
          // A new login for the child is news to every guardian, and is
          // written in this transaction: no login without the notices.
          told = await this.noticeGuardians(client, record, {
            studentId,
            branchId: student.branch_id,
            pupilName: student.full_name,
          });
        }

        // The pupil preset at the child's campus, narrowed to their own
        // record; an existing grant without the scope is narrowed, and a
        // lapsed one revived.
        const { rows: grant } = await client.query<{ id: string; inserted: boolean }>(
          `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope, granted_by)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4::jsonb, $5)
           ON CONFLICT ON CONSTRAINT role_grant_unique DO UPDATE
              SET scope = excluded.scope, valid_until = NULL
            WHERE role_grant.scope IS DISTINCT FROM excluded.scope
               OR (role_grant.valid_until IS NOT NULL AND role_grant.valid_until <= now())
           RETURNING id, (xmax = 0) AS inserted`,
          [userId, pupilRoleId, student.branch_id, OWN_RECORD, actorId],
        );
        if (grant[0]) {
          record({
            action: grant[0].inserted ? 'role_grant.created' : 'role_grant.updated',
            entityType: 'role_grant',
            entityId: grant[0].id,
            branchId: student.branch_id,
            summary: grant[0].inserted
              ? 'Pupil role granted, own record only'
              : 'Pupil role narrowed to own record',
            after: { userId, role: PUPIL_ROLE_KEY, scope: OWN_RECORD_SCOPE },
          });
        }

        if (!wrote) {
          audit({
            action: 'student.login_confirmed',
            entityType: 'student',
            entityId: studentId,
            branchId: student.branch_id,
            summary: `Login for ${student.full_name} already in place`,
          });
        }
        return { userId, created, name: student.full_name, told };
      })
      .catch((error: unknown) => {
        // Two requests racing to give one login to two pupils: the unique
        // index on student.user_id (0044) is the last word.
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException('That login was just given to somebody else. Try again.');
        }
        throw error;
      });

    const welcome =
      body.sendWelcome === false
        ? skipped()
        : await this.welcome(
            outcome.userId,
            phone,
            outcome.name,
            'pupil',
            `app-welcome:${outcome.userId}:${Date.now()}`,
          );

    // The SMS follows the commit, as the welcome does, and never undoes the
    // login. The in-app notices were written with it.
    await this.smsGuardians(outcome.told, outcome.name, studentId);
    // And a push, or WhatsApp where a guardian chose it (S3-MOB-10). Not SMS: the
    // line above already sends that one, whatever the guardian chose.
    if (outcome.told.length) {
      void this.notifications.pupilLogin(tenantId, studentId, `${studentId}:${Date.now()}`);
    }

    return this.db.withTenant(tenantId, async (client) =>
      toPupilLogin(await this.pupilRow(client, studentId), outcome.created, welcome),
    );
  }

  /**
   * Takes a pupil's login away: the record stops naming it, the pupil role
   * goes, and - when the login holds nothing else here - its sessions end.
   * The login itself is kept, holding nothing, so the record of what it did
   * keeps a name; giving the pupil a login again may reuse it.
   */
  async removePupilLogin(studentId: string): Promise<PupilLoginRemoval> {
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        branch_id: string;
        full_name: string;
        user_id: string | null;
      }>(
        'SELECT id, branch_id, full_name, user_id FROM student WHERE id = $1 FOR UPDATE',
        [studentId],
      );
      const student = rows[0];
      if (!student) throw new NotFoundException('No such student.');
      const userId = student.user_id;
      if (!userId) throw new NotFoundException('This pupil has no login of their own.');

      await client.query('UPDATE student SET user_id = NULL WHERE id = $1', [studentId]);
      audit({
        action: 'student.login_unlinked',
        entityType: 'student',
        entityId: studentId,
        branchId: student.branch_id,
        summary: `${student.full_name}’s app login removed`,
        before: { userId },
        after: { userId: null },
      });

      const { rows: revoked } = await client.query<{ id: string; branch_id: string | null }>(
        `DELETE FROM role_grant g USING role r
          WHERE g.role_id = r.id AND r.key = $2 AND g.user_id = $1
         RETURNING g.id, g.branch_id`,
        [userId, PUPIL_ROLE_KEY],
      );
      for (const grant of revoked) {
        audit({
          action: 'role_grant.revoked',
          entityType: 'role_grant',
          entityId: grant.id,
          branchId: grant.branch_id ?? undefined,
          summary: 'Pupil role revoked with the pupil’s login',
          before: { userId, role: PUPIL_ROLE_KEY, scope: OWN_RECORD_SCOPE },
        });
      }

      let sessionsRevoked = false;
      const { rows: held } = await client.query<{ count: string }>(
        'SELECT count(*) FROM role_grant WHERE user_id = $1',
        [userId],
      );
      if (Number(held[0]?.count ?? 0) === 0) {
        const ended = await client.query(
          `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'access_removed'
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
        sessionsRevoked = true;
        audit({
          action: 'auth.sessions_revoked',
          entityType: 'app_user',
          entityId: userId,
          summary: `Pupil login removed; ${ended.rowCount ?? 0} session(s) ended`,
        });
      }

      return { removed: true, grantsRevoked: revoked.length, sessionsRevoked };
    });
  }

  // ------------------------------------------------------------- internals

  /**
   * Find or create the login, link it to the child, and make sure it holds
   * the parent role at the child's campus, narrowed to its own children.
   * Inside the caller's transaction, every step audited.
   */
  private async link(
    client: PoolClient,
    audit: AuditRecorder,
    input: {
      student: { id: string; branch_id: string; full_name: string };
      parentRoleId: string;
      actorId: string;
      fullName: string;
      phone: string;
      relationship: string;
      isPrimary: boolean | undefined;
      /** Bulk: an existing link is left exactly as it is. */
      keepExisting?: boolean;
    },
  ): Promise<LinkOutcome> {
    const { student } = input;

    const { rows: found } = await client.query<{ id: string; status: string }>(
      'SELECT id, status FROM app_user WHERE phone = $1',
      [input.phone],
    );
    let userId = found[0]?.id;
    let userCreated = false;
    if (found[0]?.status === 'disabled') throw new DisabledLogin();
    // A child's own login made into a parent's would hand the child the
    // parent grant - another child's record. Refused before anything is written.
    if (userId && (await isPupilLogin(client, userId))) throw new PupilsOwnLogin();
    if (!userId) {
      userId = await this.createUser(client, audit, input.fullName, input.phone, student.branch_id);
      userCreated = true;
    }

    const { rows: existing } = await client.query<{ is_primary: boolean; relationship: string }>(
      'SELECT is_primary, relationship FROM student_guardian WHERE student_id = $1 AND user_id = $2',
      [student.id, userId],
    );
    const already = existing[0];

    let linked = false;
    if (!already || !input.keepExisting) {
      const { rows: primary } = await client.query<{ present: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM student_guardian WHERE student_id = $1 AND is_primary) AS present',
        [student.id],
      );
      // Unsaid means: keep what they were, or - for a new guardian - be the
      // primary when the child has none yet.
      const isPrimary = input.isPrimary ?? already?.is_primary ?? !primary[0]?.present;

      if (isPrimary) {
        await client.query(
          `UPDATE student_guardian SET is_primary = false
            WHERE student_id = $1 AND user_id <> $2 AND is_primary`,
          [student.id, userId],
        );
      }
      await client.query(
        `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (student_id, user_id) DO UPDATE
            SET relationship = excluded.relationship, is_primary = excluded.is_primary`,
        [student.id, userId, input.relationship, isPrimary],
      );
      linked = !already;
      if (!already || already.relationship !== input.relationship || already.is_primary !== isPrimary) {
        audit({
          action: already ? 'student_guardian.updated' : 'student_guardian.linked',
          entityType: 'student_guardian',
          entityId: student.id,
          branchId: student.branch_id,
          summary: already
            ? `Guardian of ${student.full_name} updated`
            : `${input.fullName} given app access to ${student.full_name}`,
          before: already
            ? { userId, relationship: already.relationship, isPrimary: already.is_primary }
            : undefined,
          after: { userId, relationship: input.relationship, isPrimary },
        });
      }
      // A new guardian observes their child's course discussions, seated by
      // 0052's trigger on student_guardian; this records it beside the link.
      await recordDiscussionSeats(
        client,
        audit,
        { entityType: 'student', entityId: student.id, branchId: student.branch_id },
        'a guardian given app access',
      );
    }

    // The parent role at the child's campus. A grant there already is
    // narrowed to own_children if it was not, and revived if it had lapsed:
    // a parent grant reaching the whole campus is the one shape it must not have.
    const { rows: grant } = await client.query<{ id: string; inserted: boolean }>(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope, granted_by)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4::jsonb, $5)
       ON CONFLICT ON CONSTRAINT role_grant_unique DO UPDATE
          SET scope = excluded.scope, valid_until = NULL
        WHERE role_grant.scope IS DISTINCT FROM excluded.scope
           OR (role_grant.valid_until IS NOT NULL AND role_grant.valid_until <= now())
       RETURNING id, (xmax = 0) AS inserted`,
      [userId, input.parentRoleId, student.branch_id, OWN_CHILDREN, input.actorId],
    );
    if (grant[0]) {
      audit({
        action: grant[0].inserted ? 'role_grant.created' : 'role_grant.updated',
        entityType: 'role_grant',
        entityId: grant[0].id,
        branchId: student.branch_id,
        summary: grant[0].inserted
          ? 'Parent role granted, own children only'
          : 'Parent role narrowed to own children',
        after: { userId, role: PARENT_ROLE_KEY, scope: OWN_CHILDREN_SCOPE },
      });
    }

    return { userId, userCreated, linked: linked || userCreated };
  }

  private async createUser(
    client: PoolClient,
    audit: AuditRecorder,
    fullName: string,
    phone: string,
    branchId: string,
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO app_user (tenant_id, full_name, phone, status)
       VALUES (app_current_tenant_id(), $1, $2, 'invited')
       RETURNING id`,
      [fullName, phone],
    );
    const id = rows[0]?.id;
    if (!id) throw new UnprocessableEntityException('The login could not be created.');
    audit({
      action: 'app_user.created',
      entityType: 'app_user',
      entityId: id,
      branchId,
      summary: `App login for ${fullName}`,
      after: { fullName, phone, status: 'invited' },
    });
    return id;
  }

  private async student(
    client: PoolClient,
    studentId: string,
  ): Promise<{ id: string; branch_id: string; full_name: string }> {
    const { rows } = await client.query<{ id: string; branch_id: string; full_name: string }>(
      'SELECT id, branch_id, full_name FROM student WHERE id = $1',
      [studentId],
    );
    if (!rows[0]) throw new NotFoundException('No such student.');
    return rows[0];
  }

  private async parentRole(client: PoolClient): Promise<string> {
    const { rows } = await client.query<{ id: string }>('SELECT id FROM role WHERE key = $1', [
      PARENT_ROLE_KEY,
    ]);
    if (!rows[0]) {
      throw new UnprocessableEntityException(
        'This school has no Parent role, so a guardian would have a login that opens nothing. ' +
          'Install the preset roles first.',
      );
    }
    return rows[0].id;
  }

  private async pupilRole(client: PoolClient): Promise<string> {
    const { rows } = await client.query<{ id: string }>('SELECT id FROM role WHERE key = $1', [
      PUPIL_ROLE_KEY,
    ]);
    if (!rows[0]) {
      throw new UnprocessableEntityException(
        'This school has no Pupil role, so the login would open nothing. ' +
          'Install the preset roles first.',
      );
    }
    return rows[0].id;
  }

  private async pupilRow(client: PoolClient, studentId: string): Promise<PupilLoginRow> {
    const { rows } = await client.query<PupilLoginRow>(
      `SELECT s.id, s.user_id, u.phone, u.status,
              (SELECT max(x.issued_at) FROM auth_session x WHERE x.user_id = u.id) AS last_sign_in,
              EXISTS (
                SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
                 WHERE g.user_id = u.id AND r.key = $2
                   AND coalesce((g.scope ->> 'own_record')::boolean, false)
                   AND g.valid_from <= now()
                   AND (g.valid_until IS NULL OR g.valid_until > now())
              ) AS has_pupil_role
         FROM student s LEFT JOIN app_user u ON u.id = s.user_id
        WHERE s.id = $1`,
      [studentId, PUPIL_ROLE_KEY],
    );
    if (!rows[0]) throw new NotFoundException('No such student.');
    return rows[0];
  }

  private async guardiansOf(client: PoolClient, studentId: string): Promise<GuardianAccess[]> {
    const { rows } = await client.query<{
      user_id: string;
      full_name: string;
      phone: string | null;
      status: string;
      relationship: string;
      is_primary: boolean;
      last_sign_in: Date | null;
      has_parent_role: boolean;
    }>(
      `SELECT u.id AS user_id, u.full_name, u.phone, u.status, sg.relationship, sg.is_primary,
              (SELECT max(x.issued_at) FROM auth_session x WHERE x.user_id = u.id) AS last_sign_in,
              EXISTS (
                SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
                 WHERE g.user_id = u.id AND r.key = $2
                   AND coalesce((g.scope ->> 'own_children')::boolean, false)
                   AND g.valid_from <= now()
                   AND (g.valid_until IS NULL OR g.valid_until > now())
              ) AS has_parent_role
         FROM student_guardian sg
         JOIN app_user u ON u.id = sg.user_id
        WHERE sg.student_id = $1
        ORDER BY sg.is_primary DESC, u.full_name, u.id`,
      [studentId, PARENT_ROLE_KEY],
    );
    return rows.map((r) => ({
      userId: r.user_id,
      fullName: r.full_name,
      phone: r.phone,
      relationship: r.relationship,
      isPrimary: r.is_primary,
      appStatus: appStatus(r.status, r.last_sign_in),
      lastSignInAt: r.last_sign_in?.toISOString() ?? null,
      hasParentRole: r.has_parent_role,
    }));
  }

  private async staffRow(client: PoolClient, staffId: string): Promise<StaffLoginRow> {
    const { rows } = await client.query<StaffLoginRow>(
      `SELECT s.id, s.full_name, s.user_id, u.phone, u.status,
              (SELECT max(x.issued_at) FROM auth_session x WHERE x.user_id = u.id) AS last_sign_in
         FROM staff s LEFT JOIN app_user u ON u.id = s.user_id
        WHERE s.id = $1`,
      [staffId],
    );
    if (!rows[0]) throw new NotFoundException('No such member of staff.');
    return rows[0];
  }

  /**
   * One in-app notice per guardian linked to the pupil, and one audit event
   * per notice, inside the caller's transaction. A pupil with no guardian
   * gets no notices, and that is not an error: the login still stands.
   */
  private async noticeGuardians(
    client: PoolClient,
    audit: AuditRecorder,
    input: { studentId: string; branchId: string; pupilName: string },
  ): Promise<GuardianToTell[]> {
    const { rows: school } = await client.query<{ name: string }>('SELECT name FROM tenant');
    const schoolName = school[0]?.name ?? 'The school';
    const { rows: guardians } = await client.query<{
      user_id: string;
      full_name: string;
      phone: string | null;
    }>(
      `SELECT u.id AS user_id, u.full_name, u.phone
         FROM student_guardian sg JOIN app_user u ON u.id = sg.user_id
        WHERE sg.student_id = $1
        ORDER BY sg.is_primary DESC, u.full_name, u.id`,
      [input.studentId],
    );
    for (const g of guardians) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO user_notice
           (tenant_id, branch_id, user_id, kind, title, body, about_type, about_id)
         VALUES (app_current_tenant_id(), $1, $2, 'pupil_login_given', $3, $4, 'student', $5)
         RETURNING id`,
        [
          input.branchId,
          g.user_id,
          `${input.pupilName} now has an app login`,
          `${schoolName} has given ${input.pupilName} a login of their own for the app. ` +
            'They sign in with their own mobile number. If you did not expect this, please contact the school.',
          input.studentId,
        ],
      );
      audit({
        action: 'user_notice.created',
        entityType: 'user_notice',
        entityId: rows[0]!.id,
        branchId: input.branchId,
        summary: `Told ${g.full_name} that ${input.pupilName} has an app login`,
        after: { userId: g.user_id, kind: 'pupil_login_given', studentId: input.studentId },
      });
    }
    return guardians.map((g) => ({ userId: g.user_id, name: g.full_name, phone: g.phone }));
  }

  /**
   * The same news by SMS, through the school's DLT path. Best effort: the
   * outcome is logged by the sender and never reaches the caller.
   */
  private async smsGuardians(
    guardians: GuardianToTell[],
    pupilName: string,
    studentId: string,
  ): Promise<void> {
    if (guardians.length === 0) return;
    const school = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ name: string }>('SELECT name FROM tenant');
      return rows[0]?.name ?? 'the school';
    });
    for (const g of guardians) {
      if (!g.phone) continue;
      await this.sendKnown(
        PUPIL_LOGIN_NOTICE,
        g.phone,
        { guardian: g.name, pupil: pupilName, school },
        `pupil-login-notice:${studentId}:${g.userId}:${Date.now()}`,
        g.userId,
      );
    }
  }

  /** Sends a registered template, never throwing: the caller's work is done. */
  private async sendKnown(
    template: KnownTemplate,
    phone: string,
    values: Record<string, string>,
    idempotencyKey: string,
    aboutId: string,
  ): Promise<void> {
    try {
      const has = await this.db.withCurrentTenant(async (client) => {
        const { rows } = await client.query<{ has: boolean }>(
          'SELECT EXISTS (SELECT 1 FROM sms_template WHERE key = $1) AS has',
          [template.key],
        );
        return rows[0]?.has ?? false;
      });
      if (!has) {
        await this.db.mutate(async (client, audit) => {
          await client.query(
            `INSERT INTO sms_template (tenant_id, key, name, body, variables, category)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
             ON CONFLICT (tenant_id, key) DO NOTHING`,
            [template.key, template.name, template.body, [...template.variables], template.category],
          );
          audit({
            action: 'sms.template_added',
            entityType: 'sms_template',
            summary: `Template ${template.key} added for registration`,
            after: { key: template.key, dltTemplateId: null },
          });
        });
      }
      await this.sms.send({
        template: template.key,
        to: phone,
        values,
        idempotencyKey,
        aboutType: 'app_user',
        aboutId,
      });
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) {
        let text = '(could not render)';
        try {
          text = render(template.body, template.variables, values);
        } catch {
          /* keep the placeholder */
        }
        this.logger.log(`SMS to ${phone} not sent (${error.message}). It would read: ${text}`);
      } else {
        this.logger.error(`SMS to ${phone} failed: ${(error as Error).message}`);
      }
    }
  }

  /**
   * The welcome SMS, through the school's own DLT path.
   *
   * Never fails the grant it follows: the login exists either way, and a
   * school that cannot send yet is told why in `reason`. When the school has
   * no `app_welcome` template, the registered wording is added to its list
   * with no operator id - ready to register, and not yet usable - and the
   * message it would have sent is written to the log.
   */
  private async welcome(
    userId: string,
    phone: string,
    name: string,
    audience: Audience,
    idempotencyKey: string,
  ): Promise<WelcomeOutcome> {
    const school = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ name: string; slug: string; has: boolean }>(
        `SELECT t.name, t.slug,
                EXISTS (SELECT 1 FROM sms_template WHERE key = $1) AS has
           FROM tenant t`,
        [APP_WELCOME.key],
      );
      return rows[0];
    });
    if (!school) return { status: 'not_sent', messageId: null, reason: 'No school context.' };

    if (!school.has) {
      await this.db.mutate(async (client, audit) => {
        await client.query(
          `INSERT INTO sms_template (tenant_id, key, name, body, variables, category)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, key) DO NOTHING`,
          [APP_WELCOME.key, APP_WELCOME.name, APP_WELCOME.body, [...APP_WELCOME.variables], APP_WELCOME.category],
        );
        audit({
          action: 'sms.template_added',
          entityType: 'sms_template',
          summary: `Template ${APP_WELCOME.key} added for registration`,
          after: { key: APP_WELCOME.key, dltTemplateId: null },
        });
      });
    }

    const values = { name, school: school.name, appLink: appLink(audience), schoolCode: school.slug };
    try {
      const message = await this.sms.send({
        template: APP_WELCOME.key,
        to: phone,
        values,
        idempotencyKey,
        aboutType: 'app_user',
        aboutId: userId,
      });
      return message.status === 'failed'
        ? { status: 'failed', messageId: message.id, reason: message.failure }
        : { status: 'sent', messageId: message.id, reason: null };
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) {
        const reason = error.message;
        let text = '';
        try {
          text = render(APP_WELCOME.body, APP_WELCOME.variables, values);
        } catch {
          text = '(could not render)';
        }
        this.logger.log(`Welcome SMS to ${phone} not sent (${reason}). It would read: ${text}`);
        return { status: 'not_sent', messageId: null, reason };
      }
      this.logger.error(`Welcome SMS to ${phone} failed: ${(error as Error).message}`);
      return { status: 'failed', messageId: null, reason: (error as Error).message };
    }
  }
}

interface GuardianToTell {
  userId: string;
  name: string;
  phone: string | null;
}

interface StaffLoginRow {
  id: string;
  full_name: string;
  user_id: string | null;
  phone: string | null;
  status: string | null;
  last_sign_in: Date | null;
}

interface PupilLoginRow {
  id: string;
  user_id: string | null;
  phone: string | null;
  status: string | null;
  last_sign_in: Date | null;
  has_pupil_role: boolean;
}

function toPupilLogin(row: PupilLoginRow, userCreated: boolean, welcome: WelcomeOutcome): PupilLogin {
  return {
    studentId: row.id,
    userId: row.user_id,
    phone: row.phone,
    appStatus: row.user_id ? appStatus(row.status ?? 'invited', row.last_sign_in) : 'none',
    lastSignInAt: row.last_sign_in?.toISOString() ?? null,
    hasPupilRole: row.has_pupil_role,
    userCreated,
    welcome,
  };
}

/** Whether a login is some pupil's own: student.user_id names it (0044). */
async function isPupilLogin(client: PoolClient, userId: string): Promise<boolean> {
  const { rows } = await client.query<{ present: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM student WHERE user_id = $1) AS present',
    [userId],
  );
  return rows[0]?.present ?? false;
}

/**
 * Who a login already is, in words for a refusal - or null when it is
 * nobody's: no staff record, no child, not a pupil, and no role held.
 */
async function attachments(client: PoolClient, userId: string): Promise<string | null> {
  const { rows } = await client.query<{
    staff: boolean;
    guardian: boolean;
    pupil: boolean;
    granted: boolean;
  }>(
    `SELECT EXISTS (SELECT 1 FROM staff WHERE user_id = $1) AS staff,
            EXISTS (SELECT 1 FROM student_guardian WHERE user_id = $1) AS guardian,
            EXISTS (SELECT 1 FROM student WHERE user_id = $1) AS pupil,
            EXISTS (SELECT 1 FROM role_grant WHERE user_id = $1) AS granted`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.pupil) return 'another pupil';
  if (row.guardian) return 'a parent';
  if (row.staff) return 'a member of staff';
  if (row.granted) return 'somebody who holds a role';
  return null;
}

function appStatus(status: string, lastSignIn: Date | null): 'invited' | 'signed_in' | 'disabled' {
  if (status === 'disabled') return 'disabled';
  return lastSignIn ? 'signed_in' : 'invited';
}

function toStaffLogin(row: StaffLoginRow, userCreated: boolean, welcome: WelcomeOutcome): StaffLogin {
  return {
    staffId: row.id,
    userId: row.user_id,
    phone: row.phone,
    appStatus: row.user_id ? appStatus(row.status ?? 'invited', row.last_sign_in) : 'none',
    lastSignInAt: row.last_sign_in?.toISOString() ?? null,
    userCreated,
    welcome,
  };
}

function skipped(): WelcomeOutcome {
  return { status: 'skipped', messageId: null, reason: null };
}
