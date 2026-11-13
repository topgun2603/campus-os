import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { readAt, writeAt } from '../authz/giver';
import type { At, Giver } from '../authz/giver';
import { toE164 } from '../app-access/phone';
import { hashPassword, temporaryPassword } from '../auth/password';
import { csvOf } from '../careers/careers-pipeline';
import { shortfalls, strongest, why } from './escalation';
import type { Cell } from './escalation';
import type {
  AddPerson,
  AddedPerson,
  Grant,
  GrantRole,
  GrantableRoleList,
  PasswordReset,
  PeopleExportQuery,
  PeoplePage,
  PeopleQuery,
  Person,
  Reach,
  UpdatePerson,
} from './people.dto';

/**
 * People and access (S4-API-63).
 *
 * Opening a school makes the principal's login, and app access makes the
 * parents' and pupils'. Everybody else - teachers, the office, a second
 * administrator - had a login with no role and no way to be given one. This
 * is that way: list who has a login, add one, give a role with its reach,
 * end one.
 *
 * Four rules hold throughout:
 *
 * **Never above the giver's own.** See escalation.ts. Counted only through
 * the giver's grants that name no narrower scope and that cover the campus
 * the role is given at: a campus head gives roles at their campus, not the
 * whole school.
 *
 * **App access is not given here.** The parent and pupil roles belong to the
 * student record, where the child is linked as well; the platform's roles
 * belong to the platform. Neither is grantable or endable here.
 *
 * **A school cannot lock itself out.** The last grant of its top admin role
 * is not ended, and nobody ends their own.
 *
 * **Every change is on the record**, in the transaction that makes it.
 */

/** Roles app access owns (the student record) and roles only the platform tenant has. */
export const NOT_GRANTABLE_HERE: readonly string[] = [
  'parent',
  'pupil',
  'platform_operator',
  'lms_operator',
  'careers_operator',
  'vendor',
];

/** App access's roles: a login holding only these is a parent or a pupil, not a person here. */
const APP_ROLES: readonly string[] = ['parent', 'pupil'];

/**
 * The school's top admin roles: what opening a school grants (schools.service
 * grants `principal`). `school_admin` is not a preset, but a school that
 * authors one under that key means the same thing by it.
 */
const ADMIN_ROLES: readonly string[] = ['principal', 'school_admin'];

const DEFAULT_LIMIT = 50;

/** A download beyond this is refused before any bytes: a spreadsheet that size is not one anybody opens. */
export const EXPORT_CEILING = 50_000;

/** The ceiling, which a test may lower with EXPORT_ROW_CEILING; production never sets it. */
export function exportCeiling(): number {
  const lowered = Number(process.env.EXPORT_ROW_CEILING);
  return Number.isInteger(lowered) && lowered > 0 && lowered < EXPORT_CEILING ? lowered : EXPORT_CEILING;
}

/** What dates a person: their latest grant, ended or not, else when their login was made. */
const DATED = `COALESCE((SELECT max(g.valid_from) FROM role_grant g WHERE g.user_id = u.id), u.created_at)`;

interface PersonRow {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  status: string;
  last_sign_in: Date | null;
  staff_id: string | null;
  sort_name: string;
  dated_at: Date;
}

interface GrantRow {
  id: string;
  user_id: string;
  role_id: string;
  role_key: string;
  role_name: string;
  branch_id: string | null;
  branch_name: string | null;
  scope: { class_ids?: string[]; subject_ids?: string[]; own_sections?: boolean } | null;
  valid_until: Date | null;
  valid_from: Date;
}

interface RoleRow {
  id: string;
  key: string;
  name: string;
}

/** A refusal a screen can read: a status, a code, and a sentence. */
const refuse = (
  Kind: typeof ConflictException | typeof ForbiddenException | typeof UnprocessableEntityException,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): Error => {
  const status = new Kind();
  return new Kind({ statusCode: status.getStatus(), error: status.message, code, message, ...extra });
};

@Injectable()
export class PeopleService {
  constructor(private readonly db: DatabaseService) {}

  // ------------------------------------------------------------------ reading

  async list(at: At, query: PeopleQuery): Promise<PeoplePage> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const after = query.cursor ? decodeCursor(query.cursor) : null;

    return readAt(this.db, at, async (client) => {
      const { params, where } = filters(query);
      if (after) {
        params.push(after.name, after.id);
        where.push(`(lower(u.full_name), u.id) > ($${params.length - 1}, $${params.length}::uuid)`);
      }
      params.push(limit + 1);
      const rows = await this.people(client, params, where, `LIMIT $${params.length}`);

      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: await this.present(client, page),
        nextCursor: rows.length > limit && last ? encodeCursor(last.sort_name, last.id) : null,
      };
    });
  }

  /**
   * The list's filters as a CSV (S4-API-82): everything they match, not a page,
   * with exactly the fields the list shows. Counted first and refused over the
   * ceiling; audited in the transaction that reads it.
   */
  async exportCsv(at: At, query: PeopleExportQuery): Promise<{ csv: string; filename: string }> {
    return writeAt(this.db, at, async (client, audit) => {
      const { params, where } = filters(query);
      const total = await this.peopleCount(client, params, where);
      const ceiling = exportCeiling();
      if (total > ceiling) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'Unprocessable Entity',
          code: 'too_many_rows',
          message: `That is ${total} people; a download holds at most ${ceiling}. Narrow the dates or the search and download again.`,
        });
      }
      const rows = await this.people(client, params, where, '');
      const people = await this.present(client, rows);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const day = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : '');
      const csv = csvOf(
        ['Name', 'Email', 'Phone', 'Login', 'Roles', 'Last granted', 'Last sign-in'],
        people.map((p) => [
          p.name,
          p.email,
          p.phone,
          p.status,
          p.grants.map(describeGrant).join('; '),
          day(byId.get(p.userId)?.dated_at),
          day(p.lastSignInAt ? new Date(p.lastSignInAt) : null),
        ]),
      );
      audit({
        action: 'people.exported',
        entityType: 'person',
        summary: `Downloaded ${rows.length} ${rows.length === 1 ? 'person' : 'people'} as CSV`,
        after: {
          rows: rows.length,
          filters: { q: query.q ?? null, from: query.from ?? null, to: query.to ?? null, status: query.status ?? null },
        },
      });
      return { csv, filename: `people-${new Date().toISOString().slice(0, 10)}.csv` };
    });
  }

  async grantableRoles(at: At): Promise<GrantableRoleList> {
    return readAt(this.db, at, async (client) => {
      // Any campus: the list answers "could I give this somewhere". Giving it
      // at a particular campus is checked again, against that campus. A
      // platform operator holds nothing in the school and is not held to it.
      const giver =
        at.giver.kind === 'school'
          ? strongest(await this.callerCells(client, at.giver.userId, { anyCampus: true }))
          : null;
      const { rows } = await client.query<RoleRow & { description: string | null; cells: Cell[] | null }>(
        `SELECT r.id, r.key, r.name, r.description,
                (SELECT json_agg(json_build_object('module', p.module, 'level', p.level))
                   FROM role_permission p WHERE p.role_id = r.id) AS cells
           FROM role r
          WHERE NOT r.key = ANY($1::text[])
          ORDER BY r.name, r.key`,
        [NOT_GRANTABLE_HERE],
      );
      return {
        items: rows.map((r) => {
          const missing = giver ? shortfalls(giver, r.cells ?? []) : [];
          return {
            id: r.id,
            key: r.key,
            name: r.name,
            description: r.description,
            grantable: missing.length === 0,
            why: why(missing),
          };
        }),
      };
    });
  }

  // ------------------------------------------------------------------ writing

  /**
   * A login by phone or email, optionally the login of a staff record, and
   * optionally holding a role from the start - one transaction for all of it.
   *
   * A login is one person: a number or address that is already somebody's
   * login here is a 409 naming them, never a second login and never a merge.
   *
   * A login with an email is given a temporary password (S4-API-66), returned
   * once in the answer and kept only as its hash: without one, a login added
   * by email had no way in unless the school had Firebase email links set up.
   * A phone-only login signs in by code and is given none.
   */
  async add(at: At, body: AddPerson): Promise<AddedPerson> {
    let phone: string | null = null;
    if (body.phone !== undefined && body.phone.trim() !== '') {
      phone = toE164(body.phone);
      if (!phone) {
        throw new BadRequestException(`${body.phone} is not a phone number. Ten digits, or + and the country code.`);
      }
    }
    const email = body.email?.trim().toLowerCase() || null;
    if (!phone && !email) {
      throw new BadRequestException('A login needs a phone number or an email address to sign in with.');
    }
    const name = body.name.trim();
    if (name.length < 2) throw new BadRequestException('name must be at least 2 characters');

    // Hashed before the transaction opens, so no lock waits on scrypt.
    const password = email ? temporaryPassword() : null;
    const passwordHash = password ? await hashPassword(password) : null;

    return writeAt(this.db, at, async (client, audit) => {
      const { rows: holders } = await client.query<{ id: string }>(
        `SELECT id FROM app_user
          WHERE ($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND email = $2)
          LIMIT 1`,
        [phone, email],
      );
      if (holders[0]) {
        throw refuse(
          ConflictException,
          'person_exists',
          'That phone number or email is already somebody’s login at this school.',
          { userId: holders[0].id },
        );
      }

      // Everything that can be refused is asked before anything is written.
      const role = body.roleId ? await this.grantableRole(client, body.roleId) : null;
      const reach = role ? await this.checkReach(client, body.reach) : null;
      if (role && reach) await this.mayGive(client, at.giver, role, reach.campusId);

      let staff: { id: string; branch_id: string; full_name: string } | null = null;
      if (body.staffId) {
        const { rows } = await client.query<{
          id: string;
          branch_id: string;
          full_name: string;
          user_id: string | null;
        }>('SELECT id, branch_id, full_name, user_id FROM staff WHERE id = $1 FOR UPDATE', [body.staffId]);
        const found = rows[0];
        if (!found) {
          throw refuse(UnprocessableEntityException, 'unknown_staff', 'No such member of staff at this school.');
        }
        if (found.user_id) {
          throw refuse(
            ConflictException,
            'staff_has_login',
            `${found.full_name} already has a login. Give that login a role instead.`,
            { userId: found.user_id },
          );
        }
        staff = found;
      }

      const { rows: made } = await client.query<{ id: string }>(
        `INSERT INTO app_user (tenant_id, full_name, phone, email, status)
         VALUES (app_current_tenant_id(), $1, $2, $3, 'invited')
         RETURNING id`,
        [name, phone, email],
      );
      const userId = made[0]!.id;
      if (passwordHash) {
        await client.query(
          `INSERT INTO user_credential (user_id, tenant_id, password_hash) VALUES ($1, app_current_tenant_id(), $2)`,
          [userId, passwordHash],
        );
      }
      audit({
        action: 'app_user.created',
        entityType: 'app_user',
        entityId: userId,
        branchId: staff?.branch_id,
        summary: `Login for ${name}${passwordHash ? ', with a temporary password' : ''}`,
        // That a password was issued, never the password.
        after: {
          fullName: name,
          phone,
          email,
          status: 'invited',
          staffId: staff?.id ?? null,
          temporaryPasswordIssued: passwordHash !== null,
        },
      });

      if (staff) {
        await client.query('UPDATE staff SET user_id = $2 WHERE id = $1', [staff.id, userId]);
        audit({
          action: 'staff.login_linked',
          entityType: 'staff',
          entityId: staff.id,
          branchId: staff.branch_id,
          summary: `${staff.full_name} can sign in with ${phone ?? email}`,
          before: { userId: null },
          after: { userId, phone, email },
        });
      }

      if (role && reach) {
        await this.writeGrant(client, audit, { giver: at.giver, userId, userName: name, role, reach, until: null });
      }

      return { ...(await this.person(client, userId)), temporaryPassword: password };
    }).catch((error: unknown) => {
      // Two requests racing to make one login: the unique indexes are the last word.
      if ((error as { code?: string }).code === '23505') {
        throw refuse(
          ConflictException,
          'person_exists',
          'That phone number or email is already somebody’s login at this school.',
          { userId: null },
        );
      }
      throw error;
    });
  }

  /**
   * Gives a role, at a campus or the whole school, narrowed or not.
   *
   * The same role at the same campus already in force is a 409
   * (`already_granted`) rather than a silent change of its reach: changing
   * what somebody may reach is ending one grant and giving another, so the
   * record says both. A grant there that has ended is given again - the
   * table holds one row per person, role and campus.
   */
  async grant(at: At, userId: string, body: GrantRole): Promise<Grant> {
    return writeAt(this.db, at, async (client, audit) => {
      const { rows: users } = await client.query<{ id: string; full_name: string; pupil: boolean }>(
        `SELECT u.id, u.full_name, EXISTS (SELECT 1 FROM student s WHERE s.user_id = u.id) AS pupil
           FROM app_user u WHERE u.id = $1`,
        [userId],
      );
      const user = users[0];
      if (!user) throw new NotFoundException('No such person at this school.');
      if (user.pupil) {
        throw refuse(
          ConflictException,
          'pupil_login',
          'That login is a pupil’s own. A pupil’s login is never also a member of staff’s.',
        );
      }

      const role = await this.grantableRole(client, body.roleId);
      const reach = await this.checkReach(client, body.reach);
      const until = body.validUntil ? await this.endsAt(client, body.validUntil) : null;
      await this.mayGive(client, at.giver, role, reach.campusId);

      const grantId = await this.writeGrant(client, audit, {
        giver: at.giver,
        userId,
        userName: user.full_name,
        role,
        reach,
        until,
      });
      const { userId: _owner, ...given } = (await this.grantsOf(client, [userId])).find((g) => g.id === grantId)!;
      return given;
    }).catch((error: unknown) => {
      if ((error as { code?: string }).code === '23505') {
        throw refuse(ConflictException, 'already_granted', 'That role at that campus was just given. Refresh.');
      }
      throw error;
    });
  }

  /**
   * Ends a grant now. Refused for the school's last admin, whoever asks, and
   * for one's own admin grant - which a platform operator, holding nothing in
   * the school, never has.
   */
  async end(at: At, userId: string, grantId: string): Promise<void> {
    await writeAt(this.db, at, async (client, audit) => {
      const { rows } = await client.query<GrantRow & { full_name: string }>(
        `SELECT g.id, g.user_id, g.role_id, r.key AS role_key, r.name AS role_name, g.branch_id,
                NULL::text AS branch_name, g.scope, g.valid_until, g.valid_from, u.full_name
           FROM role_grant g
           JOIN role r ON r.id = g.role_id
           JOIN app_user u ON u.id = g.user_id
          WHERE g.id = $1 AND g.user_id = $2
            AND (g.valid_until IS NULL OR g.valid_until > now())
          FOR UPDATE OF g`,
        [grantId, userId],
      );
      const grant = rows[0];
      if (!grant) throw new NotFoundException('That person holds no such grant in force.');

      if (NOT_GRANTABLE_HERE.includes(grant.role_key)) {
        throw refuse(
          UnprocessableEntityException,
          'not_grantable_here',
          'Parent and pupil roles are removed from the student record, with the child they reach.',
        );
      }

      if (ADMIN_ROLES.includes(grant.role_key)) {
        if (at.giver.kind === 'school' && userId === at.giver.userId) {
          throw refuse(
            ForbiddenException,
            'own_admin',
            'You cannot end your own admin role. Another administrator has to.',
          );
        }
        // Locked, so two administrators ending each other at once cannot both
        // succeed and leave the school with nobody.
        const { rows: others } = await client.query<{ id: string }>(
          `SELECT g.id
             FROM role_grant g
             JOIN role r ON r.id = g.role_id
             JOIN app_user u ON u.id = g.user_id
            WHERE r.key = ANY($1::text[]) AND g.id <> $2
              AND u.status <> 'disabled'
              AND g.valid_from <= now()
              AND (g.valid_until IS NULL OR g.valid_until > now())
            FOR UPDATE OF g`,
          [ADMIN_ROLES, grantId],
        );
        if (others.length === 0) {
          throw refuse(
            ConflictException,
            'last_admin',
            `${grant.full_name} is the school’s last ${grant.role_name}. Give the role to somebody else first, ` +
              'or nobody could manage the school.',
          );
        }
      }

      // Taking away is held to the same rule as giving: somebody who could not
      // have given this role cannot end it either.
      await this.mayGive(client, at.giver, { id: grant.role_id, key: grant.role_key, name: grant.role_name }, grant.branch_id);

      await client.query(
        // Strictly after valid_from, which the window check insists on.
        `UPDATE role_grant SET valid_until = GREATEST(now(), valid_from + interval '1 microsecond')
          WHERE id = $1`,
        [grantId],
      );
      audit({
        action: 'role_grant.ended',
        entityType: 'role_grant',
        entityId: grantId,
        branchId: grant.branch_id ?? undefined,
        summary: `${grant.role_name} ended for ${grant.full_name}`,
        before: {
          userId,
          roleKey: grant.role_key,
          campusId: grant.branch_id,
          scope: grant.scope,
          validUntil: grant.valid_until?.toISOString() ?? null,
        },
      });

      // Somebody left holding nothing is signed out, as app access does. With
      // something left, nothing needs ending: every permission check reads
      // role_grant live, so the ended role stops working now.
      const { rows: held } = await client.query<{ count: string }>(
        `SELECT count(*) FROM role_grant
          WHERE user_id = $1 AND (valid_until IS NULL OR valid_until > now())`,
        [userId],
      );
      if (Number(held[0]?.count ?? 0) === 0) {
        const ended = await client.query(
          `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'access_removed'
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
        audit({
          action: 'auth.sessions_revoked',
          entityType: 'app_user',
          entityId: userId,
          summary: `Last role ended; ${ended.rowCount ?? 0} session(s) ended`,
        });
      }
    });
  }

  /**
   * A person's name, phone and email (S4-API-65).
   *
   * Changing what somebody signs in with is an account-takeover path: point
   * the principal's login at your own number and the next OTP is yours. So a
   * school user edits a person only when every role that person holds is one
   * they could give - the rule granting and ending already follow - and
   * editing oneself is always allowed. A platform operator, holding nothing
   * in the school, is not held to it.
   *
   * A changed phone or email ends every open session of the login: whoever
   * signed in with the old one is not necessarily this person, which is
   * usually why it is being corrected. A name alone ends nothing.
   *
   * The staff record's own phone and email are left alone: they are the
   * register's facts, not the login's (migration 0187), and app access does
   * not keep them in step either - the staff register shows both.
   *
   * A parent's or pupil's login is app access's (the student record), so it
   * is `not_editable_here` - the edit's counterpart of `not_grantable_here`.
   */
  async update(at: At, userId: string, body: UpdatePerson): Promise<Person> {
    if (body.name === undefined && body.phone === undefined && body.email === undefined) {
      throw new BadRequestException('Nothing to change: send a name, a phone or an email.');
    }
    let name: string | undefined;
    if (body.name !== undefined) {
      name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name.length < 2) throw new BadRequestException('name must be at least 2 characters');
    }
    let phone: string | null | undefined;
    if (body.phone === null) phone = null;
    else if (body.phone !== undefined) {
      phone = toE164(body.phone);
      if (!phone) {
        throw new BadRequestException(`${body.phone} is not a phone number. Ten digits, or + and the country code.`);
      }
    }
    let email: string | null | undefined;
    if (body.email === null) email = null;
    else if (body.email !== undefined) email = body.email.trim().toLowerCase();

    try {
      return await writeAt(this.db, at, async (client, audit) => {
        const { rows: users } = await client.query<{
          id: string;
          full_name: string;
          phone: string | null;
          email: string | null;
        }>('SELECT id, full_name, phone, email FROM app_user WHERE id = $1 FOR UPDATE', [userId]);
        const user = users[0];
        if (!user) throw new NotFoundException('No such person at this school.');

        await this.notAppAccess(client, userId);
        if (at.giver.kind === 'school' && at.giver.userId !== userId) {
          await this.mayManage(client, at.giver, userId, `edit ${user.full_name}, who holds`);
        }

        const next = {
          name: name ?? user.full_name,
          phone: phone === undefined ? user.phone : phone,
          email: email === undefined ? user.email : email,
        };
        if (!next.phone && !next.email) {
          throw refuse(
            UnprocessableEntityException,
            'needs_phone_or_email',
            'A login needs a phone number or an email address to sign in with. Keep one of the two.',
          );
        }

        const before: Record<string, string | null> = {};
        const after: Record<string, string | null> = {};
        if (next.name !== user.full_name) {
          before['fullName'] = user.full_name;
          after['fullName'] = next.name;
        }
        if (next.phone !== user.phone) {
          before['phone'] = user.phone;
          after['phone'] = next.phone;
        }
        if (next.email !== user.email) {
          before['email'] = user.email;
          after['email'] = next.email;
        }

        if (Object.keys(after).length === 0) {
          const same = (await this.people(client, [APP_ROLES, userId], ['u.id = $2'], '', true))[0]!;
          throw new Unchanged((await this.present(client, [same]))[0]!);
        }

        if ('phone' in after && next.phone) {
          const { rows } = await client.query('SELECT 1 FROM app_user WHERE phone = $1 AND id <> $2', [next.phone, userId]);
          if (rows[0]) throw refuse(ConflictException, 'phone_taken', 'That phone number is somebody else’s login at this school.');
        }
        if ('email' in after && next.email) {
          const { rows } = await client.query('SELECT 1 FROM app_user WHERE lower(email) = $1 AND id <> $2', [
            next.email,
            userId,
          ]);
          if (rows[0]) throw refuse(ConflictException, 'email_taken', 'That email is somebody else’s login at this school.');
        }

        await client.query('UPDATE app_user SET full_name = $2, phone = $3, email = $4 WHERE id = $1', [
          userId,
          next.name,
          next.phone,
          next.email,
        ]);
        audit({
          action: 'app_user.details_changed',
          entityType: 'app_user',
          entityId: userId,
          summary: `Login details of ${next.name} changed: ${Object.keys(after).join(', ')}`,
          before,
          after,
        });

        if ('phone' in after || 'email' in after) {
          const ended = await client.query(
            `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'identity_changed'
              WHERE user_id = $1 AND revoked_at IS NULL`,
            [userId],
          );
          audit({
            action: 'auth.sessions_revoked',
            entityType: 'app_user',
            entityId: userId,
            summary: `Sign-in details changed; ${ended.rowCount ?? 0} session(s) ended`,
          });
        }

        const person = (await this.people(client, [APP_ROLES, userId], ['u.id = $2'], '', true))[0]!;
        return (await this.present(client, [person]))[0]!;
      });
    } catch (error: unknown) {
      if (error instanceof Unchanged) return error.person;
      if ((error as { code?: string }).code === '23505') {
        // Two requests racing for one number or address: the unique indexes are the last word.
        const email = String((error as { constraint?: string }).constraint ?? '').includes('email');
        throw refuse(
          ConflictException,
          email ? 'email_taken' : 'phone_taken',
          `That ${email ? 'email' : 'phone number'} is somebody else’s login at this school.`,
        );
      }
      throw error;
    }
  }

  /**
   * A new temporary password for somebody who cannot get in (S4-API-66).
   *
   * Held to the edit's rule (S4-API-65): a school user resets only somebody
   * all of whose roles they could give - otherwise a clerk resets the
   * principal's password and signs in as them. Never one's own here: that is
   * POST /v1/me/password, which asks for the current one. A platform operator
   * may reset anyone, the principal included - which is how a school whose
   * only administrator has forgotten theirs gets back in.
   *
   * Every session of theirs ends: whoever is signed in may be the reason for
   * the reset. A lock from failed sign-ins is lifted with it.
   */
  async resetPassword(at: At, userId: string): Promise<PasswordReset> {
    // Hashed before the transaction opens, so no lock waits on scrypt.
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);

    return writeAt(this.db, at, async (client, audit) => {
      const user = await this.lockUser(client, userId);
      if (at.giver.kind === 'school' && at.giver.userId === userId) {
        throw refuse(
          UnprocessableEntityException,
          'use_change_password',
          'To change your own password, use Change password, which asks for the one you have now.',
        );
      }
      await this.notAppAccess(client, userId);
      if (!user.email) {
        throw refuse(
          UnprocessableEntityException,
          'no_email',
          `${user.full_name} signs in by phone, with a one-time code, and has no password to reset. ` +
            'Add an email to give them one.',
        );
      }
      await this.mayManage(client, at.giver, userId, `reset the password of ${user.full_name}, who holds`);

      await client.query(
        `INSERT INTO user_credential (user_id, tenant_id, password_hash)
         VALUES ($1, app_current_tenant_id(), $2)
         ON CONFLICT (user_id) DO UPDATE
            SET password_hash = excluded.password_hash, failed_attempts = 0, locked_until = NULL`,
        [userId, passwordHash],
      );
      audit({
        action: 'auth.password_reset',
        entityType: 'app_user',
        entityId: userId,
        // That it was reset, and for which login - never the password.
        summary: `Temporary password issued to ${user.full_name}`,
        after: { login: user.email },
      });
      await this.endSessions(client, audit, userId, 'password_reset', 'Password reset');
      return { temporaryPassword: password, login: user.email };
    });
  }

  /**
   * A leaver's login is closed (S4-API-66): it signs in no more, by any
   * means, every session ends, and an access token already issued stops
   * reaching any module (authz/permission.service.ts). Their grants are kept,
   * so enabling them again gives back exactly what they had, and the record
   * of what they held is untouched.
   *
   * Never oneself, never somebody above one's own, and never the school's
   * last active administrator - a school with nobody able to manage it is
   * locked out whoever did it, so the platform is held to that one too.
   */
  async disable(at: At, userId: string): Promise<Person> {
    try {
      return await writeAt(this.db, at, async (client, audit) => {
        const user = await this.lockUser(client, userId);
        if (at.giver.kind === 'school' && at.giver.userId === userId) {
          throw refuse(ForbiddenException, 'not_yourself', 'You cannot disable your own login. Another administrator has to.');
        }
        await this.notAppAccess(client, userId);
        await this.mayManage(client, at.giver, userId, `disable ${user.full_name}, who holds`);
        if (user.status === 'disabled') throw new Unchanged(await this.person(client, userId));

        const { rows: admin } = await client.query<{ role_name: string }>(
          `SELECT r.name AS role_name
             FROM role_grant g JOIN role r ON r.id = g.role_id
            WHERE g.user_id = $1 AND r.key = ANY($2::text[])
              AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
            LIMIT 1`,
          [userId, ADMIN_ROLES],
        );
        if (admin[0]) {
          // Locked as ending a grant locks them, so two administrators
          // disabling each other at once cannot both succeed.
          const { rows: others } = await client.query<{ id: string }>(
            `SELECT g.id
               FROM role_grant g
               JOIN role r ON r.id = g.role_id
               JOIN app_user u ON u.id = g.user_id
              WHERE r.key = ANY($1::text[]) AND g.user_id <> $2
                AND u.status <> 'disabled'
                AND g.valid_from <= now()
                AND (g.valid_until IS NULL OR g.valid_until > now())
              FOR UPDATE OF g, u`,
            [ADMIN_ROLES, userId],
          );
          if (others.length === 0) {
            throw refuse(
              ConflictException,
              'last_admin',
              `${user.full_name} is the school’s last active ${admin[0].role_name}. Give the role to somebody ` +
                'else first, or nobody could manage the school.',
            );
          }
        }

        await client.query(`UPDATE app_user SET status = 'disabled' WHERE id = $1`, [userId]);
        audit({
          action: 'app_user.disabled',
          entityType: 'app_user',
          entityId: userId,
          summary: `${user.full_name} disabled: can no longer sign in`,
          before: { status: user.status },
          after: { status: 'disabled' },
        });
        await this.endSessions(client, audit, userId, 'disabled', 'Login disabled');
        return this.person(client, userId);
      });
    } catch (error: unknown) {
      if (error instanceof Unchanged) return error.person;
      throw error;
    }
  }

  /** Lets a disabled login sign in again, with the roles it kept. Held to the same rules as disabling. */
  async enable(at: At, userId: string): Promise<Person> {
    try {
      return await writeAt(this.db, at, async (client, audit) => {
        const user = await this.lockUser(client, userId);
        if (at.giver.kind === 'school' && at.giver.userId === userId) {
          throw refuse(ForbiddenException, 'not_yourself', 'Another administrator has to enable your login.');
        }
        await this.notAppAccess(client, userId);
        await this.mayManage(client, at.giver, userId, `enable ${user.full_name}, who holds`);
        if (user.status !== 'disabled') throw new Unchanged(await this.person(client, userId));

        await client.query(`UPDATE app_user SET status = 'active' WHERE id = $1`, [userId]);
        audit({
          action: 'app_user.enabled',
          entityType: 'app_user',
          entityId: userId,
          summary: `${user.full_name} enabled: can sign in again`,
          before: { status: 'disabled' },
          after: { status: 'active' },
        });
        return this.person(client, userId);
      });
    } catch (error: unknown) {
      if (error instanceof Unchanged) return error.person;
      throw error;
    }
  }

  // ---------------------------------------------------------------- internals

  /** The login, locked for the change; 404 when it is not this school's. */
  private async lockUser(
    client: PoolClient,
    userId: string,
  ): Promise<{ id: string; full_name: string; email: string | null; status: string }> {
    const { rows } = await client.query<{ id: string; full_name: string; email: string | null; status: string }>(
      'SELECT id, full_name, email, status FROM app_user WHERE id = $1 FOR UPDATE',
      [userId],
    );
    if (!rows[0]) throw new NotFoundException('No such person at this school.');
    return rows[0];
  }

  /** A parent's or pupil's login is app access's: the student record manages it. */
  private async notAppAccess(client: PoolClient, userId: string): Promise<void> {
    if (!(await this.people(client, [APP_ROLES, userId], ['u.id = $2'], ''))[0]) {
      throw refuse(
        UnprocessableEntityException,
        'not_editable_here',
        'A parent’s or a pupil’s login is changed from the student record, through app access.',
      );
    }
  }

  /**
   * Acting on somebody's login is held to what giving their roles would be
   * (S4-API-65): 403 above_your_own unless the caller could give every role
   * they hold. Not asked of a platform operator.
   */
  private async mayManage(client: PoolClient, by: Giver, userId: string, doing: string): Promise<void> {
    if (by.kind !== 'school') return;
    const { rows: held } = await client.query<RoleRow & { branch_id: string | null }>(
      `SELECT r.id, r.key, r.name, g.branch_id
         FROM role_grant g JOIN role r ON r.id = g.role_id
        WHERE g.user_id = $1 AND (g.valid_until IS NULL OR g.valid_until > now())
        ORDER BY r.name, g.id`,
      [userId],
    );
    for (const grant of held) await this.mayGive(client, by, grant, grant.branch_id, doing);
  }

  /** Ends every open session of a login, on the record. */
  private async endSessions(
    client: PoolClient,
    audit: AuditRecorder,
    userId: string,
    reason: string,
    why: string,
  ): Promise<void> {
    const ended = await client.query(
      `UPDATE auth_session SET revoked_at = now(), revoked_reason = $2
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, reason],
    );
    audit({
      action: 'auth.sessions_revoked',
      entityType: 'app_user',
      entityId: userId,
      summary: `${why}; ${ended.rowCount ?? 0} session(s) ended`,
    });
  }

  private async person(client: PoolClient, userId: string): Promise<Person> {
    const row = (await this.people(client, [APP_ROLES, userId], ['u.id = $2'], '', true))[0]!;
    return (await this.present(client, [row]))[0]!;
  }

  /** The role, refused when it is unknown or one this screen does not give. */
  private async grantableRole(client: PoolClient, roleId: string): Promise<RoleRow> {
    const { rows } = await client.query<RoleRow>('SELECT id, key, name FROM role WHERE id = $1', [roleId]);
    const role = rows[0];
    if (!role) throw refuse(UnprocessableEntityException, 'unknown_role', 'No such role at this school.');
    if (NOT_GRANTABLE_HERE.includes(role.key)) {
      throw refuse(
        UnprocessableEntityException,
        'not_grantable_here',
        APP_ROLES.includes(role.key)
          ? `The ${role.name} role is given from the student record, where the child is linked as well.`
          : `The ${role.name} role is the platform’s, not a school’s.`,
      );
    }
    return role;
  }

  /** Every campus, class and subject named must be this school's, and the classes and subjects at that campus. */
  private async checkReach(client: PoolClient, reach: Reach | undefined): Promise<CheckedReach> {
    const campusId = reach?.campusId ?? null;
    const classIds = [...new Set(reach?.classIds ?? [])];
    const subjectIds = [...new Set(reach?.subjectIds ?? [])];

    if (campusId) {
      const { rows } = await client.query('SELECT 1 FROM branch WHERE id = $1', [campusId]);
      if (!rows[0]) throw refuse(UnprocessableEntityException, 'unknown_campus', 'No such campus at this school.');
    }
    for (const [table, ids, code, noun] of [
      ['class', classIds, 'unknown_class', 'class'],
      ['subject', subjectIds, 'unknown_subject', 'subject'],
    ] as const) {
      if (!ids.length) continue;
      const { rows } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM ${table} WHERE id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR branch_id = $2)`,
        [ids, campusId],
      );
      if (Number(rows[0]?.n ?? 0) !== ids.length) {
        throw refuse(
          UnprocessableEntityException,
          code,
          campusId
            ? `A ${noun} named is not at this campus, or not at this school.`
            : `A ${noun} named is not at this school.`,
        );
      }
    }

    const scope: Record<string, unknown> = {};
    if (classIds.length) scope['class_ids'] = classIds;
    if (subjectIds.length) scope['subject_ids'] = subjectIds;
    if (reach?.ownSections) scope['own_sections'] = true;
    // An empty scope is refused by the table: no narrowing is NULL.
    return { campusId, scope: Object.keys(scope).length ? scope : null };
  }

  /** A date alone is through the end of that day, India time. It must be in the future. */
  private async endsAt(client: PoolClient, value: string): Promise<Date> {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const { rows } = await client.query<{ until: Date; future: boolean }>(
      dateOnly
        ? `SELECT t AS until, t > now() AS future
             FROM (SELECT (($1::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') AS t) x`
        : 'SELECT $1::timestamptz AS until, $1::timestamptz > now() AS future',
      [value],
    );
    if (!rows[0]?.future) {
      throw refuse(UnprocessableEntityException, 'past_end', 'A grant’s end must be in the future.');
    }
    return rows[0].until;
  }

  /**
   * 403 above_your_own when the role gives more, anywhere, than the caller
   * holds at that campus. Not asked of a platform operator (authz/giver.ts).
   */
  private async mayGive(
    client: PoolClient,
    by: Giver,
    role: RoleRow,
    campusId: string | null,
    doing = 'give or end',
  ): Promise<void> {
    if (by.kind !== 'school') return;
    const giver = strongest(await this.callerCells(client, by.userId, { anyCampus: false, campusId }));
    const { rows } = await client.query<Cell>('SELECT module, level FROM role_permission WHERE role_id = $1', [
      role.id,
    ]);
    const missing = shortfalls(giver, rows);
    if (missing.length) {
      throw refuse(
        ForbiddenException,
        'above_your_own',
        `You cannot ${doing} ${role.name}${campusId ? ' at this campus' : ' for the whole school'}: ${why(missing)}`,
        { modules: missing.map((m) => m.module) },
      );
    }
  }

  /**
   * The cells the caller's grants carry. Only grants with no narrower scope
   * count - somebody reaching three classes does not hand out a campus - and,
   * for a particular campus, only grants at that campus or the whole school.
   * The school's plan is not asked: a closed module is closed for whoever is
   * given the role too, so it is not an escalation.
   */
  private async callerCells(
    client: PoolClient,
    callerId: string,
    where: { anyCampus: true } | { anyCampus: false; campusId: string | null },
  ): Promise<Cell[]> {
    const { rows } = await client.query<Cell>(
      `SELECT p.module, p.level
         FROM role_grant g JOIN role_permission p ON p.role_id = g.role_id
        WHERE g.user_id = $1 AND g.scope IS NULL
          AND g.valid_from <= now()
          AND (g.valid_until IS NULL OR g.valid_until > now())
          AND ($2::boolean OR g.branch_id IS NULL OR g.branch_id = $3::uuid)`,
      [callerId, where.anyCampus, where.anyCampus ? null : where.campusId],
    );
    return rows;
  }

  /** Inserts the grant, or gives an ended one again. 409 when the same role at the same campus is in force. */
  private async writeGrant(
    client: PoolClient,
    audit: AuditRecorder,
    input: {
      giver: Giver;
      userId: string;
      userName: string;
      role: RoleRow;
      reach: CheckedReach;
      until: Date | null;
    },
  ): Promise<string> {
    const { userId, role, reach, until } = input;
    // granted_by names a login of this school; a platform operator has none here.
    const grantedBy = input.giver.kind === 'school' ? input.giver.userId : null;
    const scope = reach.scope ? JSON.stringify(reach.scope) : null;

    const { rows: existing } = await client.query<{ id: string; in_force: boolean }>(
      `SELECT id, (valid_until IS NULL OR valid_until > now()) AS in_force
         FROM role_grant
        WHERE user_id = $1 AND role_id = $2 AND branch_id IS NOT DISTINCT FROM $3::uuid
        FOR UPDATE`,
      [userId, role.id, reach.campusId],
    );
    const prior = existing[0];
    if (prior?.in_force) {
      throw refuse(
        ConflictException,
        'already_granted',
        `${input.userName} already holds ${role.name} ${reach.campusId ? 'at this campus' : 'for the whole school'}. ` +
          'End it first to give it with a different reach.',
        { grantId: prior.id },
      );
    }

    let grantId: string;
    if (prior) {
      await client.query(
        `UPDATE role_grant
            SET scope = $2::jsonb, valid_from = now(), valid_until = $3, granted_by = $4
          WHERE id = $1`,
        [prior.id, scope, until, grantedBy],
      );
      grantId = prior.id;
    } else {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope, valid_until, granted_by)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4::jsonb, $5, $6)
         RETURNING id`,
        [userId, role.id, reach.campusId, scope, until, grantedBy],
      );
      grantId = rows[0]!.id;
    }

    audit({
      action: 'role_grant.created',
      entityType: 'role_grant',
      entityId: grantId,
      branchId: reach.campusId ?? undefined,
      summary: `${role.name} given to ${input.userName}${reach.campusId ? ' at a campus' : ' for the whole school'}`,
      after: {
        userId,
        roleKey: role.key,
        campusId: reach.campusId,
        scope: reach.scope,
        validUntil: until?.toISOString() ?? null,
        ...(prior ? { givenAgain: true } : {}),
      },
    });
    return grantId;
  }

  /**
   * The logins this screen is about. In: anybody holding a role in force
   * other than app access's, and anybody holding nothing who is not a parent
   * or a pupil either - a login just made, a staff login with no role yet.
   * Out: logins that are only app access, now or before.
   */
  private async people(
    client: PoolClient,
    params: unknown[],
    where: string[],
    tail: string,
    anyone = false,
  ): Promise<PersonRow[]> {
    const conditions = [...where, scope(anyone)];
    const { rows } = await client.query<PersonRow>(
      `SELECT u.id, u.full_name, u.phone, u.email, u.status,
              (SELECT max(x.issued_at) FROM auth_session x WHERE x.user_id = u.id) AS last_sign_in,
              (SELECT s.id FROM staff s WHERE s.user_id = u.id LIMIT 1) AS staff_id,
              lower(u.full_name) AS sort_name,
              ${DATED} AS dated_at
         FROM app_user u
        WHERE ${conditions.join(' AND ')}
        ORDER BY lower(u.full_name), u.id
        ${tail}`,
      params,
    );
    return rows;
  }

  private async peopleCount(client: PoolClient, params: unknown[], where: string[]): Promise<number> {
    const { rows } = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM app_user u WHERE ${[...where, scope(false)].join(' AND ')}`,
      params,
    );
    return Number(rows[0]?.n ?? 0);
  }

  private async present(client: PoolClient, rows: PersonRow[]): Promise<Person[]> {
    const grants = await this.grantsOf(
      client,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      userId: r.id,
      name: r.full_name,
      phone: r.phone,
      email: r.email,
      status: r.status === 'disabled' ? 'disabled' : 'active',
      lastSignInAt: r.last_sign_in?.toISOString() ?? null,
      staffId: r.staff_id,
      grants: grants.filter((g) => g.userId === r.id).map(({ userId: _u, ...g }) => g),
    }));
  }

  private async grantsOf(client: PoolClient, userIds: string[]): Promise<(Grant & { userId: string })[]> {
    if (!userIds.length) return [];
    const { rows } = await client.query<GrantRow>(
      `SELECT g.id, g.user_id, g.role_id, r.key AS role_key, r.name AS role_name,
              g.branch_id, b.name AS branch_name, g.scope, g.valid_until, g.valid_from
         FROM role_grant g
         JOIN role r ON r.id = g.role_id
         LEFT JOIN branch b ON b.id = g.branch_id
        WHERE g.user_id = ANY($1::uuid[])
          AND (g.valid_until IS NULL OR g.valid_until > now())
        ORDER BY r.name, b.name NULLS FIRST, g.id`,
      [userIds],
    );
    return rows.map((g) => ({
      id: g.id,
      userId: g.user_id,
      roleId: g.role_id,
      roleKey: g.role_key,
      roleName: g.role_name,
      campusId: g.branch_id,
      campusName: g.branch_name,
      classIds: g.scope?.class_ids ?? [],
      subjectIds: g.scope?.subject_ids ?? [],
      ownSections: g.scope?.own_sections === true,
      validUntil: g.valid_until?.toISOString() ?? null,
      grantedAt: g.valid_from.toISOString(),
    }));
  }
}

/** The logins this screen is about; see PeopleService.people. */
function scope(anyone: boolean): string {
  return anyone
    ? '$1::text[] IS NOT NULL'
    : `(
        EXISTS (SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
                 WHERE g.user_id = u.id AND NOT r.key = ANY($1::text[])
                   AND (g.valid_until IS NULL OR g.valid_until > now()))
        OR (NOT EXISTS (SELECT 1 FROM role_grant g
                         WHERE g.user_id = u.id AND (g.valid_until IS NULL OR g.valid_until > now()))
            AND NOT EXISTS (SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
                             WHERE g.user_id = u.id AND r.key = ANY($1::text[]))
            AND NOT EXISTS (SELECT 1 FROM student_guardian sg WHERE sg.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM student s WHERE s.user_id = u.id)))`;
}

/** The search, date and status filters shared by the list and its download. $1 is app access's roles. */
function filters(query: Pick<PeopleQuery, 'q' | 'from' | 'to' | 'status'>): { params: unknown[]; where: string[] } {
  const params: unknown[] = [APP_ROLES];
  const where: string[] = [];
  const q = query.q?.trim() ? `%${escapeLike(query.q.trim())}%` : null;
  if (q) {
    params.push(q);
    const n = params.length;
    where.push(
      `(u.full_name ILIKE $${n} ESCAPE '\\' OR u.phone ILIKE $${n} ESCAPE '\\' OR u.email ILIKE $${n} ESCAPE '\\')`,
    );
  }
  if (query.from) {
    params.push(query.from);
    where.push(`${DATED} >= $${params.length}::timestamptz`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`${DATED} < $${params.length}::timestamptz`);
  }
  if (query.status) where.push(query.status === 'disabled' ? "u.status = 'disabled'" : "u.status <> 'disabled'");
  return { params, where };
}

/** One grant in a sentence: the role, and where and how far it reaches. */
function describeGrant(g: Grant): string {
  const reach = [
    g.campusName ?? 'whole school',
    ...(g.classIds.length ? [`${g.classIds.length} ${g.classIds.length === 1 ? 'class' : 'classes'}`] : []),
    ...(g.subjectIds.length ? [`${g.subjectIds.length} ${g.subjectIds.length === 1 ? 'subject' : 'subjects'}`] : []),
    ...(g.ownSections ? ['own sections'] : []),
    ...(g.validUntil ? [`until ${g.validUntil.slice(0, 10)}`] : []),
  ];
  return `${g.roleName} (${reach.join(', ')})`;
}

/** An edit that changes nothing: rolled back unwritten, and answered with the person as they are. */
class Unchanged extends Error {
  constructor(readonly person: Person) {
    super('unchanged');
  }
}

interface CheckedReach {
  campusId: string | null;
  scope: Record<string, unknown> | null;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function encodeCursor(name: string, id: string): string {
  return Buffer.from(JSON.stringify([name, id]), 'utf8').toString('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodeCursor(cursor: string): { name: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(parsed) && typeof parsed[0] === 'string' && typeof parsed[1] === 'string' && UUID.test(parsed[1])) {
      return { name: parsed[0], id: parsed[1] };
    }
  } catch {
    // Falls through to the refusal.
  }
  throw new BadRequestException('That cursor is not one of ours.');
}
