import { HttpException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import {
  ScopeService,
  placementWithin,
  staffWithin,
  type StudentScope,
} from '../authz/scope.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import {
  AppAccessService,
  DisabledLogin,
  PUPILS_OWN_LOGIN,
  PupilsOwnLogin,
} from '../app-access/app-access.service';
import { toE164 } from '../app-access/phone';
import { translateStudent } from '../students/students.service';
import { translateStaff } from '../staff/staff.service';
import {
  isoDate,
  readPlaces,
  resolveCampus,
  resolvePlacement,
  type Places,
} from '../students/placement';
import type {
  ImportRoster,
  ImportRosterStaff,
  RosterCounts,
  RosterGuardianRow,
  RosterImportProblem,
  RosterImportResult,
  RosterStaffImportResult,
  RosterStaffRow,
  RosterStudentRow,
} from './roster.dto';

/**
 * Carries an import's verdict out through a rolled-back transaction - the
 * same device the student import uses. A dry run runs the real writes to
 * learn what they would say, then must leave nothing behind.
 */
class RosterUnwound<T> extends Error {
  constructor(readonly result: T) {
    super('roster import unwound');
    this.name = 'RosterUnwound';
  }
}

const zero = (): RosterCounts => ({ added: 0, changed: 0, unchanged: 0 });

/** A student either written by this file or already on the roster. */
interface KnownStudent {
  id: string;
  branch_id: string;
  section_id: string | null;
  full_name: string;
}

/** What an error thrown inside a row says to the person fixing the file. */
const say = (error: unknown, fallback: string): string => {
  if (error instanceof HttpException) return error.message;
  if (error instanceof DisabledLogin) {
    return 'That number belongs to a login this school has disabled. Re-enable it first.';
  }
  if (error instanceof PupilsOwnLogin) return PUPILS_OWN_LOGIN;
  return fallback;
};

/** A refusal decided inside a row's savepoint, reported against its line. */
class RowProblem extends Error {}

/** A student write the database refused, in words. */
const studentProblem = (error: unknown, fallback: string): string =>
  (error as { constraint?: string }).constraint === 'student_external_id_unique'
    ? 'That id is already another student at this school.'
    : say(translateStudent(error), fallback);

const key = (value: string): string => value.trim().toLocaleLowerCase();

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Fills the roster from another system's export, and keeps it filled
 * (S4-API-38, ADR-0026).
 *
 * The plain student import adds children and refuses a number it already
 * has. This one is for a school whose register lives in another vendor's ERP
 * and is re-imported every term or every week, so a person it already has is
 * updated rather than refused, matched first on the other system's id and
 * then on the school's own number.
 *
 * What it keeps from the student import, deliberately:
 *
 *  - One transaction for the file. Any problem anywhere unwinds all of it, and
 *    every problem is returned at once, by sheet and line.
 *  - A dry run is the real run, rolled back.
 *  - Places by name, through the same resolution (placement.ts), and reach by
 *    the same rule: a row outside the caller's reach is a problem on its line.
 *  - One audit event per person written, beside one for the file.
 *
 * And what it adds: nobody is deleted because they are absent from a file.
 * A file is often one class, or this week's joiners. Leavers are marked by
 * their status column.
 */
@Injectable()
export class RosterService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly access: AppAccessService,
  ) {}

  /** Students and their guardians, in one transaction. */
  async importRoster(
    tenantId: string,
    actorId: string,
    body: ImportRoster,
  ): Promise<RosterImportResult> {
    const students = body.students ?? [];
    const guardians = body.guardians ?? [];
    const dryRun = body.dryRun ?? false;

    // Nothing to do, said without opening a transaction - mutate() rightly
    // refuses one that records nothing.
    if (students.length === 0 && guardians.length === 0) {
      return { committed: false, students: zero(), guardians: zero(), problems: [] };
    }

    const reach = await this.scope.studentScope(tenantId, actorId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const problems: RosterImportProblem[] = [];
        const places = await readPlaces(client);

        // Students this file names, by external id and by admission number,
        // so a guardian row can name a child added three lines above it.
        const inFile = new Map<string, KnownStudent>();

        const studentCounts = zero();
        const seenExternal = new Map<string, number>();
        const seenAdmission = new Map<string, number>();

        for (const row of students) {
          const outcome = await this.studentRow(client, audit, row, {
            places,
            reach,
            seenExternal,
            seenAdmission,
          });
          if ('problem' in outcome) {
            problems.push({
              sheet: 'students',
              line: row.line,
              key: row.externalId?.trim() || row.admissionNo,
              message: outcome.problem,
            });
            continue;
          }
          studentCounts[outcome.counted] += 1;
          const ext = row.externalId?.trim();
          if (ext) inFile.set(key(ext), outcome.student);
          inFile.set(key(row.admissionNo), outcome.student);
        }

        const guardianCounts = zero();
        if (guardians.length > 0) {
          let parentRoleId: string | undefined;
          try {
            parentRoleId = await this.access.parentRole(client);
          } catch (error) {
            // The school has no Parent role: every guardian would be a login
            // that opens nothing. Said once, against the first guardian row.
            const first = guardians[0] as RosterGuardianRow;
            problems.push({
              sheet: 'guardians',
              line: first.line,
              key: first.externalId?.trim() || first.phone,
              message: say(error, 'Guardians cannot be added at this school yet.'),
            });
          }

          if (parentRoleId) {
            const seenGuardian = new Map<string, number>();
            const seenPhone = new Map<string, number>();
            for (const row of guardians) {
              const outcome = await this.guardianRow(client, audit, row, {
                actorId,
                parentRoleId,
                reach,
                inFile,
                seenGuardian,
                seenPhone,
              });
              if ('problem' in outcome) {
                problems.push({
                  sheet: 'guardians',
                  line: row.line,
                  key: row.externalId?.trim() || row.phone,
                  message: outcome.problem,
                });
                continue;
              }
              guardianCounts[outcome.counted] += 1;
            }
          }
        }

        /*
         * One event for the file, beside one per person written.
         *
         * Per person answers "who added this child"; this answers "what did
         * Monday's sync do", and it is also what a re-import that changed
         * nobody records - running it was still something somebody did.
         */
        audit({
          action: 'roster.imported',
          entityType: 'roster_import',
          summary:
            `Roster import: students ${studentCounts.added} added, ${studentCounts.changed} changed, ` +
            `${studentCounts.unchanged} unchanged; guardians ${guardianCounts.added} added, ` +
            `${guardianCounts.changed} changed, ${guardianCounts.unchanged} unchanged`,
          after: { students: studentCounts, guardians: guardianCounts },
        });

        const clean = problems.length === 0;
        const result: RosterImportResult = {
          committed: !dryRun && clean,
          students: clean ? studentCounts : zero(),
          guardians: clean ? guardianCounts : zero(),
          problems,
        };
        if (dryRun || !clean) throw new RosterUnwound(result);
        return result;
      });
    } catch (error) {
      if (error instanceof RosterUnwound) return error.result as RosterImportResult;
      throw error;
    }
  }

  /** The register of staff, in one transaction. */
  async importStaff(
    tenantId: string,
    actorId: string,
    body: ImportRosterStaff,
  ): Promise<RosterStaffImportResult> {
    const dryRun = body.dryRun ?? false;
    if (body.rows.length === 0) return { committed: false, staff: zero(), problems: [] };

    // The campuses whose register this person may write, by the route's own
    // requirement (staff_hr_payroll W).
    const reach = await this.scope.staffScope(tenantId, actorId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const problems: RosterImportProblem[] = [];
        const places = await readPlaces(client);
        const counts = zero();
        const seenExternal = new Map<string, number>();
        const seenEmployee = new Map<string, number>();

        for (const row of body.rows) {
          const outcome = await this.staffRow(client, audit, row, {
            places,
            canWrite: (branchId) => staffWithin(reach, branchId),
            seenExternal,
            seenEmployee,
          });
          if ('problem' in outcome) {
            problems.push({
              sheet: 'staff',
              line: row.line,
              key: row.externalId?.trim() || row.employeeNo,
              message: outcome.problem,
            });
            continue;
          }
          counts[outcome.counted] += 1;
        }

        audit({
          action: 'roster.staff_imported',
          entityType: 'roster_import',
          summary:
            `Staff import: ${counts.added} added, ${counts.changed} changed, ` +
            `${counts.unchanged} unchanged`,
          after: { staff: counts },
        });

        const clean = problems.length === 0;
        const result: RosterStaffImportResult = {
          committed: !dryRun && clean,
          staff: clean ? counts : zero(),
          problems,
        };
        if (dryRun || !clean) throw new RosterUnwound(result);
        return result;
      });
    } catch (error) {
      if (error instanceof RosterUnwound) return error.result as RosterStaffImportResult;
      throw error;
    }
  }

  // ------------------------------------------------------------ students

  private async studentRow(
    client: PoolClient,
    audit: AuditRecorder,
    row: RosterStudentRow,
    ctx: {
      places: Places;
      reach: StudentScope;
      seenExternal: Map<string, number>;
      seenAdmission: Map<string, number>;
    },
  ): Promise<{ problem: string } | { counted: keyof RosterCounts; student: KnownStudent }> {
    const admissionNo = row.admissionNo.trim();
    const fullName = row.fullName.trim();
    const externalId = row.externalId?.trim() || null;

    if (!admissionNo || !fullName) {
      return { problem: 'A row needs both an admission number and a name.' };
    }

    // Twins inside the file, which the database would only see as the
    // second write - by then naming one line and not the pair.
    if (externalId) {
      const twin = ctx.seenExternal.get(key(externalId));
      if (twin !== undefined) return { problem: `The same id is on line ${twin} of this file.` };
      ctx.seenExternal.set(key(externalId), row.line);
    }
    const twin = ctx.seenAdmission.get(key(admissionNo));
    if (twin !== undefined) {
      return { problem: `The same admission number is on line ${twin} of this file.` };
    }
    ctx.seenAdmission.set(key(admissionNo), row.line);

    const born = isoDate(row.dateOfBirth);
    if (!born.ok) return { problem: born.message };

    /*
     * Who this row is, if they are here already.
     *
     * The other system's id first: it is the one key that survives a
     * renumbering. Then the admission number, which is how a school that
     * imported once without ids gets them attached on the next run rather
     * than a second copy of every child.
     */
    type Existing = {
      id: string;
      branch_id: string;
      section_id: string | null;
      admission_no: string;
      full_name: string;
      date_of_birth: string | null;
      gender: string | null;
      status: string;
      external_id: string | null;
    };
    const columns = `id, branch_id, section_id, admission_no, full_name,
                     date_of_birth::text AS date_of_birth, gender, status, external_id`;
    let existing: Existing | undefined;
    if (externalId) {
      existing = (
        await client.query<Existing>(`SELECT ${columns} FROM student WHERE external_id = $1`, [
          externalId,
        ])
      ).rows[0];
    }
    if (!existing) {
      const byNumber = (
        await client.query<Existing>(`SELECT ${columns} FROM student WHERE admission_no = $1`, [
          admissionNo,
        ])
      ).rows[0];
      if (byNumber?.external_id && externalId && byNumber.external_id !== externalId) {
        return {
          problem:
            `Admission number ${admissionNo} is already a student whose id in the other system is ` +
            `${byNumber.external_id}, not ${externalId}.`,
        };
      }
      existing = byNumber;
    }

    // Absent place columns leave a known child where they sit. For a new
    // one they mean "not placed yet", as in the student import.
    const namesPlace = Boolean(row.campus?.trim() || row.className?.trim() || row.section?.trim());
    let branchId: string;
    let sectionId: string | null;
    if (existing && !namesPlace) {
      branchId = existing.branch_id;
      sectionId = existing.section_id;
    } else {
      const placement = resolvePlacement(ctx.places, row);
      if (!placement.ok) return { problem: placement.message };
      branchId = placement.branchId;
      sectionId = placement.sectionId;
      if (!placementWithin(ctx.reach, { branchId, sectionId })) {
        return {
          problem: sectionId
            ? `${placement.placedIn} is not a section you may admit students to.`
            : 'You may admit students only to your own sections, so this row needs a class and section.',
        };
      }
    }

    if (!existing) {
      return this.addStudent(client, audit, row, {
        branchId,
        sectionId,
        admissionNo,
        fullName,
        externalId,
        dateOfBirth: born.value,
      });
    }

    // The child as they are now has to be in reach too: a class teacher's
    // file cannot rename, or move into their own section, a child in
    // somebody else's.
    if (!placementWithin(ctx.reach, { branchId: existing.branch_id, sectionId: existing.section_id })) {
      return { problem: `${admissionNo} is a student you may not change.` };
    }
    if (existing.branch_id !== branchId) {
      return {
        problem:
          'This row moves a student to another campus. That is a transfer, not a correction, and ' +
          'an import does not make it.',
      };
    }

    const next = {
      admission_no: admissionNo,
      full_name: fullName,
      date_of_birth: born.value ?? existing.date_of_birth,
      gender: row.gender?.trim() || existing.gender,
      section_id: sectionId,
      status: row.status ?? existing.status,
      external_id: externalId ?? existing.external_id,
    };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (column) => next[column] !== existing[column],
    );
    const student: KnownStudent = {
      id: existing.id,
      branch_id: existing.branch_id,
      section_id: next.section_id,
      full_name: next.full_name,
    };
    if (changed.length === 0) return { counted: 'unchanged', student };

    try {
      await client.query('SAVEPOINT roster_row');
      await client.query(
        `UPDATE student
            SET admission_no = $2, full_name = $3, date_of_birth = $4::date, gender = $5,
                section_id = $6, status = $7, external_id = $8
          WHERE id = $1`,
        [
          existing.id,
          next.admission_no,
          next.full_name,
          next.date_of_birth,
          next.gender,
          next.section_id,
          next.status,
          next.external_id,
        ],
      );
      const pick = (from: Record<string, unknown>) =>
        Object.fromEntries(changed.map((column) => [column, from[column]]));
      audit({
        action: next.status !== existing.status ? 'student.status_changed' : 'student.amended',
        entityType: 'student',
        entityId: existing.id,
        branchId: existing.branch_id,
        summary: `${next.full_name} updated by a roster import`,
        before: pick(existing),
        after: { ...pick(next), via: 'roster_import' },
      });
      if (next.status !== existing.status) {
        // A leaver leaves their course discussions, by trigger (0052).
        await recordDiscussionSeats(
          client,
          audit,
          { entityType: 'student', entityId: existing.id, branchId: existing.branch_id },
          'a change of status at the school',
        );
      }
      await client.query('RELEASE SAVEPOINT roster_row');
      return { counted: 'changed', student };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT roster_row').catch(() => undefined);
      return { problem: studentProblem(error, 'That student could not be updated.') };
    }
  }

  private async addStudent(
    client: PoolClient,
    audit: AuditRecorder,
    row: RosterStudentRow,
    values: {
      branchId: string;
      sectionId: string | null;
      admissionNo: string;
      fullName: string;
      externalId: string | null;
      dateOfBirth: string | null;
    },
  ): Promise<{ problem: string } | { counted: 'added'; student: KnownStudent }> {
    try {
      await client.query('SAVEPOINT roster_row');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO student
           (tenant_id, branch_id, admission_no, full_name, date_of_birth, gender, section_id,
            status, external_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          values.branchId,
          values.admissionNo,
          values.fullName,
          values.dateOfBirth,
          row.gender?.trim() || null,
          values.sectionId,
          row.status ?? 'enrolled',
          values.externalId,
        ],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error('no row');
      audit({
        action: 'student.created',
        entityType: 'student',
        entityId: id,
        branchId: values.branchId,
        after: {
          admissionNo: values.admissionNo,
          fullName: values.fullName,
          externalId: values.externalId,
          via: 'roster_import',
        },
      });
      await client.query('RELEASE SAVEPOINT roster_row');
      return {
        counted: 'added',
        student: {
          id,
          branch_id: values.branchId,
          section_id: values.sectionId,
          full_name: values.fullName,
        },
      };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT roster_row').catch(() => undefined);
      return { problem: studentProblem(error, 'That student could not be created.') };
    }
  }

  // ----------------------------------------------------------- guardians

  private async guardianRow(
    client: PoolClient,
    audit: AuditRecorder,
    row: RosterGuardianRow,
    ctx: {
      actorId: string;
      parentRoleId: string;
      reach: StudentScope;
      inFile: Map<string, KnownStudent>;
      seenGuardian: Map<string, number>;
      seenPhone: Map<string, number>;
    },
  ): Promise<{ problem: string } | { counted: keyof RosterCounts }> {
    const fullName = row.fullName.trim();
    const relationship = row.relationship?.trim() || 'Guardian';
    const externalId = row.externalId?.trim() || null;
    if (!fullName) return { problem: 'A guardian row needs a name.' };

    const phone = toE164(row.phone);
    if (!phone) return { problem: `${row.phone} is not a mobile number. Ten digits, with or without +91.` };

    if (externalId) {
      const twin = ctx.seenGuardian.get(key(externalId));
      if (twin !== undefined) return { problem: `The same id is on line ${twin} of this file.` };
      ctx.seenGuardian.set(key(externalId), row.line);
    }
    const twin = ctx.seenPhone.get(phone);
    if (twin !== undefined) {
      return {
        problem: `The same phone is on line ${twin} of this file. One number is one person: put all their children on one row.`,
      };
    }
    ctx.seenPhone.set(phone, row.line);

    // The children, each in this file or already on the roster, and each
    // within the caller's reach - linking a parent to a child is a write to
    // that child's record.
    const children: KnownStudent[] = [];
    for (const named of row.students) {
      const child = ctx.inFile.get(key(named)) ?? (await this.findStudent(client, named.trim()));
      if (!child) return { problem: `There is no student "${named.trim()}" on this file or the roster.` };
      if (!placementWithin(ctx.reach, { branchId: child.branch_id, sectionId: child.section_id })) {
        return { problem: `${named.trim()} is a student you may not change.` };
      }
      if (!children.some((c) => c.id === child.id)) children.push(child);
    }

    try {
      await client.query('SAVEPOINT roster_row');
      const counted = await this.writeGuardian(client, audit, {
        ...ctx,
        fullName,
        phone,
        relationship,
        externalId,
        children,
      });
      await client.query('RELEASE SAVEPOINT roster_row');
      return { counted };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT roster_row').catch(() => undefined);
      if (error instanceof RowProblem) return { problem: error.message };
      const known = say(error, '');
      if (known) return { problem: known };
      const constraint = (error as { constraint?: string }).constraint;
      if (constraint === 'guardian_external_id_one_per_user') {
        return { problem: 'That number belongs to a guardian who already has another id in the other system.' };
      }
      throw error;
    }
  }

  private async writeGuardian(
    client: PoolClient,
    audit: AuditRecorder,
    input: {
      actorId: string;
      parentRoleId: string;
      fullName: string;
      phone: string;
      relationship: string;
      externalId: string | null;
      children: KnownStudent[];
    },
  ): Promise<keyof RosterCounts> {
    const { phone, externalId } = input;
    let wrote = false;

    const mapped = externalId
      ? (
          await client.query<{ user_id: string }>(
            'SELECT user_id FROM guardian_external_id WHERE external_id = $1',
            [externalId],
          )
        ).rows[0]?.user_id
      : undefined;
    const holder = (
      await client.query<{ id: string }>('SELECT id FROM app_user WHERE phone = $1', [phone])
    ).rows[0];

    let userId: string | undefined;
    if (mapped) {
      /*
       * Known by the other system's id: that system is saying this is the
       * same person, so a new number or a corrected name is theirs. A new
       * number already somebody else's login is refused - one number is one
       * person.
       */
      if (holder && holder.id !== mapped) {
        throw new RowProblem('That number is already the login of somebody else at this school.');
      }
      const { rows } = await client.query<{ phone: string | null; full_name: string; status: string }>(
        'SELECT phone, full_name, status FROM app_user WHERE id = $1',
        [mapped],
      );
      const user = rows[0];
      if (!user) throw new RowProblem('That guardian could not be found.');
      if (user.status === 'disabled') throw new DisabledLogin();
      if (user.phone !== phone) {
        await client.query('UPDATE app_user SET phone = $2 WHERE id = $1', [mapped, phone]);
        // Whoever signed in with the old number is not necessarily this
        // person - as when a member of staff's number is corrected.
        await client.query(
          `UPDATE auth_session SET revoked_at = now(), revoked_reason = 'phone_changed'
            WHERE user_id = $1 AND method = 'otp' AND revoked_at IS NULL`,
          [mapped],
        );
        audit({
          action: 'app_user.phone_set',
          entityType: 'app_user',
          entityId: mapped,
          summary: `Login phone for ${input.fullName} set by a roster import`,
          before: { phone: user.phone },
          after: { phone },
        });
        wrote = true;
      }
      if (user.full_name !== input.fullName) {
        await client.query('UPDATE app_user SET full_name = $2 WHERE id = $1', [
          mapped,
          input.fullName,
        ]);
        audit({
          action: 'app_user.renamed',
          entityType: 'app_user',
          entityId: mapped,
          summary: `${user.full_name} renamed by a roster import`,
          before: { fullName: user.full_name },
          after: { fullName: input.fullName },
        });
        wrote = true;
      }
      userId = mapped;
    } else if (holder) {
      // Known by phone only. The name stays as it is: a number matched
      // without the other system's word for it may be a staff login or a
      // parent registered here first, and renaming them is not the file's call.
      userId = holder.id;
    }
    const known = Boolean(userId);

    for (const child of input.children) {
      if (userId) {
        const { rows } = await client.query<{ relationship: string }>(
          'SELECT relationship FROM student_guardian WHERE student_id = $1 AND user_id = $2',
          [child.id, userId],
        );
        if (rows[0]?.relationship === input.relationship) continue;
      }
      // The same path the guardian screen takes: a login made or found,
      // linked, and given the parent role narrowed to their own children.
      const outcome = await this.access.link(client, audit, {
        student: { id: child.id, branch_id: child.branch_id, full_name: child.full_name },
        parentRoleId: input.parentRoleId,
        actorId: input.actorId,
        fullName: input.fullName,
        phone,
        relationship: input.relationship,
        isPrimary: undefined,
      });
      userId = outcome.userId;
      wrote = true;
    }

    if (externalId && !mapped && userId) {
      await client.query(
        `INSERT INTO guardian_external_id (tenant_id, external_id, user_id)
         VALUES (app_current_tenant_id(), $1, $2)`,
        [externalId, userId],
      );
      audit({
        action: 'guardian.external_id_set',
        entityType: 'app_user',
        entityId: userId,
        summary: `${input.fullName} matched to ${externalId} in the other system`,
        after: { externalId },
      });
      wrote = true;
    }

    if (!known) return 'added';
    return wrote ? 'changed' : 'unchanged';
  }

  /** A child already on the roster, by external id before admission number. */
  private async findStudent(client: PoolClient, named: string): Promise<KnownStudent | undefined> {
    const { rows } = await client.query<KnownStudent>(
      `SELECT id, branch_id, section_id, full_name FROM student
        WHERE external_id = $1 OR admission_no = $1
        ORDER BY (external_id = $1) DESC NULLS LAST
        LIMIT 1`,
      [named],
    );
    return rows[0];
  }

  // --------------------------------------------------------------- staff

  private async staffRow(
    client: PoolClient,
    audit: AuditRecorder,
    row: RosterStaffRow,
    ctx: {
      places: Places;
      canWrite: (branchId: string) => boolean;
      seenExternal: Map<string, number>;
      seenEmployee: Map<string, number>;
    },
  ): Promise<{ problem: string } | { counted: keyof RosterCounts }> {
    const employeeNo = row.employeeNo.trim();
    const fullName = row.fullName.trim();
    const externalId = row.externalId?.trim() || null;
    if (!employeeNo || !fullName) return { problem: 'A row needs both an employee number and a name.' };

    if (externalId) {
      const twin = ctx.seenExternal.get(key(externalId));
      if (twin !== undefined) return { problem: `The same id is on line ${twin} of this file.` };
      ctx.seenExternal.set(key(externalId), row.line);
    }
    const twin = ctx.seenEmployee.get(key(employeeNo));
    if (twin !== undefined) {
      return { problem: `The same employee number is on line ${twin} of this file.` };
    }
    ctx.seenEmployee.set(key(employeeNo), row.line);

    const joined = isoDate(row.joinedOn);
    if (!joined.ok) return { problem: joined.message };
    const left = isoDate(row.leftOn);
    if (!left.ok) return { problem: left.message };

    let phone: string | null = null;
    if (row.phone?.trim()) {
      phone = toE164(row.phone);
      if (!phone) return { problem: `${row.phone} is not a mobile number. Ten digits, with or without +91.` };
    }

    const campus = resolveCampus(ctx.places, row.campus);
    if (!campus.ok) return { problem: campus.message };

    type Existing = {
      id: string;
      branch_id: string;
      employee_no: string;
      full_name: string;
      designation: string | null;
      category: string | null;
      joined_on: string;
      left_on: string | null;
      status: string;
      external_id: string | null;
      user_id: string | null;
      phone: string | null;
    };
    const columns = `s.id, s.branch_id, s.employee_no, s.full_name, s.designation, s.category,
                     s.joined_on::text AS joined_on, s.left_on::text AS left_on, s.status,
                     s.external_id, s.user_id, u.phone`;
    const from = 'staff s LEFT JOIN app_user u ON u.id = s.user_id';
    let existing: Existing | undefined;
    if (externalId) {
      existing = (
        await client.query<Existing>(`SELECT ${columns} FROM ${from} WHERE s.external_id = $1`, [
          externalId,
        ])
      ).rows[0];
    }
    if (!existing) {
      const byNumber = (
        await client.query<Existing>(`SELECT ${columns} FROM ${from} WHERE s.employee_no = $1`, [
          employeeNo,
        ])
      ).rows[0];
      if (byNumber?.external_id && externalId && byNumber.external_id !== externalId) {
        return {
          problem:
            `Employee number ${employeeNo} is already somebody whose id in the other system is ` +
            `${byNumber.external_id}, not ${externalId}.`,
        };
      }
      existing = byNumber;
    }

    const single = ctx.places.branches.length === 1 ? ctx.places.branches[0]?.id : undefined;
    const branchId = campus.branchId ?? existing?.branch_id ?? single;
    if (!branchId) {
      return { problem: 'This school has more than one campus, so a row has to name one.' };
    }
    if (!ctx.canWrite(branchId) || (existing && !ctx.canWrite(existing.branch_id))) {
      return { problem: 'That campus’s register is not one you may change.' };
    }

    // A leaver needs a date, and 'left' is the one status that has one (0014).
    // Marked without a date, they left the day the file says so.
    const status = row.status ?? existing?.status ?? 'active';
    const leftOn = status === 'left' ? (left.value ?? existing?.left_on ?? today()) : null;

    try {
      await client.query('SAVEPOINT roster_row');
      let staffId: string;
      let counted: keyof RosterCounts;

      if (!existing) {
        if (!joined.value) {
          throw new RowProblem('Somebody new to the register needs the date they joined.');
        }
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO staff
             (tenant_id, branch_id, employee_no, full_name, designation, category, joined_on,
              left_on, status, external_id)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            branchId,
            employeeNo,
            fullName,
            row.role?.trim() || null,
            row.category?.trim() || null,
            joined.value,
            leftOn,
            status,
            externalId,
          ],
        );
        staffId = rows[0]?.id as string;
        audit({
          action: 'staff.added',
          entityType: 'staff',
          entityId: staffId,
          branchId,
          after: { employeeNo, fullName, externalId, via: 'roster_import' },
        });
        counted = 'added';
      } else {
        staffId = existing.id;
        const next = {
          branch_id: branchId,
          employee_no: employeeNo,
          full_name: fullName,
          designation: row.role?.trim() || existing.designation,
          category: row.category?.trim() || existing.category,
          joined_on: joined.value ?? existing.joined_on,
          left_on: leftOn,
          status,
          external_id: externalId ?? existing.external_id,
        };
        const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
          (column) => next[column] !== existing[column],
        );
        counted = 'unchanged';
        if (changed.length > 0) {
          await client.query(
            `UPDATE staff
                SET branch_id = $2, employee_no = $3, full_name = $4, designation = $5,
                    category = $6, joined_on = $7::date, left_on = $8::date, status = $9,
                    external_id = $10
              WHERE id = $1`,
            [
              staffId,
              next.branch_id,
              next.employee_no,
              next.full_name,
              next.designation,
              next.category,
              next.joined_on,
              next.left_on,
              next.status,
              next.external_id,
            ],
          );
          const pick = (source: Record<string, unknown>) =>
            Object.fromEntries(changed.map((column) => [column, source[column]]));
          audit({
            action: next.status !== existing.status ? 'staff.status_changed' : 'staff.amended',
            entityType: 'staff',
            entityId: staffId,
            branchId,
            summary: `${fullName} updated by a roster import`,
            before: pick(existing),
            after: { ...pick(next), via: 'roster_import' },
          });
          counted = 'changed';
        }
      }

      // The login, by the same path the staff screen takes. Unchanged
      // numbers are left alone, so a re-import writes nothing about them.
      if (phone && phone !== existing?.phone) {
        await this.access.attachStaffPhone(client, audit, staffId, phone);
        if (counted === 'unchanged') counted = 'changed';
      }

      await client.query('RELEASE SAVEPOINT roster_row');
      return { counted };
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT roster_row').catch(() => undefined);
      if (error instanceof RowProblem) return { problem: error.message };
      const translated = translateStaff(error);
      if (translated instanceof HttpException) return { problem: translated.message };
      if ((error as { constraint?: string }).constraint === 'staff_external_id_unique') {
        return { problem: 'That id is already somebody else on the register.' };
      }
      throw error;
    }
  }
}
