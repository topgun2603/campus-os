import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService, placementWithin } from '../authz/scope.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import type {
  AcademicClass,
  AcademicQuery,
  AcademicSection,
  AcademicSubject,
  AcademicYearView,
  AmendClass,
  AmendSection,
  ClassTeacherOptions,
  AmendSubject,
  AmendTerm,
  AcademicTerm,
  CreateClass,
  BulkSections,
  BulkSectionsResult,
  CreateSection,
  CreateSubject,
  CreateTerm,
  CopyYear,
} from './academic.dto';

interface ClassRow {
  id: string;
  name: string;
  ordinal: number;
  academic_year: string;
  branch_id: string;
  active: boolean;
}

interface SectionRow {
  id: string;
  class_id: string;
  name: string;
  room: string | null;
  capacity: number | null;
  class_teacher_id: string | null;
  active: boolean;
  student_count: string;
}

interface SubjectRow {
  id: string;
  code: string;
  name: string;
  ordinal: number;
  academic_year: string;
  branch_id: string;
  active: boolean;
  exam_optional: boolean;
}

interface TermRow {
  id: string;
  name: string;
  ordinal: number;
  academic_year: string;
  branch_id: string;
  starts_on: string | null;
  ends_on: string | null;
}

const TERM_COLUMNS = `id, name, ordinal, academic_year, branch_id,
  to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on`;

/**
 * The academic structure a school authors: classes, sections and subjects.
 *
 * Deliberately not the same read as ClassesService. That one answers "which
 * classes hold a child I may see", which is what a filter chip is made of - it
 * inner-joins student and narrows by the caller's scope, so a class created
 * thirty seconds ago holds nobody and does not appear. Correct there, useless
 * here: this is the screen that just created it.
 *
 * So this service reads the structure itself and counts students against it
 * rather than being defined by them. The narrowing that remains is RLS, which
 * is the floor everywhere and enough here - the structure of the school is not
 * a secret from anybody who works in it, and the write side is where a
 * permission actually bites.
 */
@Injectable()
export class AcademicService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  // ----------------------------------------------------------------- reading

  /**
   * The year's structure, or with `placeable` only the rooms this person may
   * put a child in.
   *
   * `placeable` asks canPlace's own question - placementWithin over the
   * caller's student scope, with each section's campus as its class's - so an
   * enrolment form offers exactly the sections the guard would let through.
   * One scope read for the whole list rather than a query per section.
   */
  async view(tenantId: string, query: AcademicQuery, userId?: string): Promise<AcademicYearView> {
    const view = await this.structure(tenantId, query);
    if (!userId) return query.placeable ? { ...view, classes: [] } : view;
    const scope = await this.scope.studentScope(tenantId, userId);

    /*
     * A pupil (S3-API-42) reads the subject list their library filters are made
     * of, and nothing about how the school is laid out: their own campus's
     * subjects only, no classes, sections or head-counts. "Only a pupil" is a
     * fact about reach - the student rule gives them their own record and
     * nothing wider - not a check on a role name.
     */
    if (
      scope.ownRecord &&
      !scope.everyone &&
      !scope.guardianOf &&
      scope.branchIds.length === 0 &&
      scope.sectionIds.length === 0
    ) {
      const branches = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ branch_id: string }>(
          'SELECT DISTINCT branch_id FROM student WHERE user_id = $1',
          [userId],
        );
        return new Set(rows.map((r) => r.branch_id));
      });
      return {
        ...view,
        classes: [],
        branches: view.branches.filter((b) => branches.has(b.id)),
        subjects: view.subjects.filter((s) => branches.has(s.branchId)),
        terms: view.terms.filter((t) => branches.has(t.branchId)),
      };
    }

    if (!query.placeable) return view;
    return {
      ...view,
      classes: view.classes
        .map((k) => ({
          ...k,
          sections: k.sections.filter((s) =>
            placementWithin(scope, { branchId: k.branchId, sectionId: s.id }),
          ),
        }))
        .filter((k) => k.sections.length > 0),
    };
  }

  private async structure(tenantId: string, query: AcademicQuery): Promise<AcademicYearView> {
    return this.db.withTenant(tenantId, async (client) => {
      const years = await this.yearsOf(client);
      // The newest year, because that is the one being run. A school opening
      // this screen in September is not looking at 2019-20.
      const year = query.academicYear ?? years[0] ?? currentAcademicYear();

      const params: unknown[] = [year];
      let branch = '';
      if (query.branchId) {
        params.push(query.branchId);
        branch = `AND branch_id = $${params.length}`;
      }

      const classes = await client.query<ClassRow>(
        `SELECT id, name, ordinal, academic_year, branch_id, active
           FROM class
          WHERE academic_year = $1 ${branch}
          ORDER BY ordinal, name`,
        params,
      );

      const subjects = await client.query<SubjectRow>(
        `SELECT id, code, name, ordinal, academic_year, branch_id, active, exam_optional
           FROM subject
          WHERE academic_year = $1 ${branch}
          ORDER BY ordinal, name`,
        params,
      );

      const terms = await client.query<TermRow>(
        `SELECT ${TERM_COLUMNS}
           FROM academic_term
          WHERE academic_year = $1 ${branch}
          ORDER BY ordinal, name`,
        params,
      );

      const ids = classes.rows.map((row) => row.id);

      /*
       * A LEFT JOIN, and the count is of enrolled students only.
       *
       * Left, because a section with nobody in it is the normal state of a
       * section somebody just made, and an inner join would hide exactly the
       * row the reader is looking for. Enrolled only, because a section's
       * useful number is how many desks are taken - a leaver keeps their
       * record and their section_id, and counting them would tell a school
       * that 8-B has fifty-one children in forty chairs.
       */
      const sections = ids.length
        ? await client.query<SectionRow>(
            `SELECT sec.id, sec.class_id, sec.name, sec.room, sec.capacity,
                    sec.class_teacher_id, sec.active,
                    count(s.id) FILTER (WHERE s.status = 'enrolled') AS student_count
               FROM section sec
               LEFT JOIN student s ON s.section_id = sec.id
              WHERE sec.class_id = ANY($1::uuid[])
              GROUP BY sec.id
              ORDER BY sec.name`,
            [ids],
          )
        : { rows: [] as SectionRow[] };

      const branches = await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM branch ORDER BY created_at',
      );

      const links = subjects.rows.length
        ? await client.query<{ subject_id: string; class_id: string }>(
            `SELECT subject_id, class_id FROM class_subject
              WHERE subject_id = ANY($1::uuid[])`,
            [subjects.rows.map((row) => row.id)],
          )
        : { rows: [] as { subject_id: string; class_id: string }[] };

      const byClass = new Map<string, AcademicSection[]>();
      for (const row of sections.rows) {
        const list = byClass.get(row.class_id) ?? [];
        list.push({
          id: row.id,
          name: row.name,
          room: row.room,
          capacity: row.capacity,
          classTeacherId: row.class_teacher_id,
          active: row.active,
          studentCount: Number(row.student_count),
        });
        byClass.set(row.class_id, list);
      }

      const bySubject = new Map<string, string[]>();
      for (const row of links.rows) {
        const list = bySubject.get(row.subject_id) ?? [];
        list.push(row.class_id);
        bySubject.set(row.subject_id, list);
      }

      return {
        academicYear: year,
        branches: branches.rows,
        years: years.length ? years : [year],
        classes: classes.rows.map(
          (row): AcademicClass => ({
            id: row.id,
            name: row.name,
            ordinal: row.ordinal,
            academicYear: row.academic_year,
            branchId: row.branch_id,
            active: row.active,
            sections: byClass.get(row.id) ?? [],
          }),
        ),
        subjects: subjects.rows.map(
          (row): AcademicSubject => ({
            id: row.id,
            code: row.code,
            name: row.name,
            ordinal: row.ordinal,
            academicYear: row.academic_year,
            branchId: row.branch_id,
            active: row.active,
            examOptional: row.exam_optional,
            classIds: bySubject.get(row.id) ?? [],
          }),
        ),
        terms: terms.rows.map(termView),
      };
    });
  }

  // ---------------------------------------------------------------- classes

  async createClass(tenantId: string, body: CreateClass): Promise<AcademicYearView> {
    await this.db.mutate(async (client, audit) => {
      const branchId = body.branchId ?? (await firstBranch(client));
      if (!branchId) throw new NotFoundException('This school has no campus to put a class in.');

      /*
       * The ordinal, when the caller did not choose one.
       *
       * Sorting classes by name puts "Grade 10" before "Grade 2" and no school
       * lists them that way, so the column exists - but asking somebody adding
       * "Grade 9" to also supply "9" is asking them to do the computer's job.
       * Next-after-the-last is right nearly always and wrong harmlessly: the
       * screen can drag it into place.
       */
      const ordinal = body.ordinal ?? (await nextOrdinal(client, 'class', body.academicYear, branchId));

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT ON CONSTRAINT class_unique_per_year DO NOTHING
         RETURNING id`,
        [branchId, body.academicYear, body.name.trim(), ordinal],
      );

      const created = rows[0];
      if (!created) {
        throw new ConflictException(
          `This campus already has a class called ${body.name.trim()} in ${body.academicYear}.`,
        );
      }

      audit({
        action: 'academic.class_created',
        entityType: 'class',
        entityId: created.id,
        after: { name: body.name.trim(), academicYear: body.academicYear, ordinal, branchId },
      });
    });

    return this.view(tenantId, { academicYear: body.academicYear });
  }

  async amendClass(tenantId: string, id: string, body: AmendClass): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<ClassRow>(
        client,
        'SELECT id, name, ordinal, academic_year, branch_id, active FROM class WHERE id = $1',
        [id],
        'No such class.',
      );

      const next = {
        name: body.name?.trim() ?? before.name,
        ordinal: body.ordinal ?? before.ordinal,
        active: body.active ?? before.active,
      };

      await client.query('UPDATE class SET name = $2, ordinal = $3, active = $4 WHERE id = $1', [
        id,
        next.name,
        next.ordinal,
        next.active,
      ]);

      audit({
        action: next.active === before.active ? 'academic.class_amended' : 'academic.class_retired',
        entityType: 'class',
        entityId: id,
        before: { name: before.name, ordinal: before.ordinal, active: before.active },
        after: next,
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * The classes of one year and campus, renumbered into the order given.
   *
   * One statement rather than a loop, and one audit event rather than a dozen:
   * a drag is a single decision, and a trail that records it as twelve
   * renumberings is a trail nobody can read back. `unnest WITH ORDINALITY` is
   * what turns the array's own order into the ordinals, so the array IS the
   * answer and nothing here has to trust a number the client computed.
   */
  async reorderClasses(tenantId: string, ids: string[]): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const wanted = [...new Set(ids)];
      if (wanted.length !== ids.length) {
        throw new ConflictException('That order names the same class twice.');
      }
      const first = wanted[0];
      if (!first) throw new ConflictException('That order is empty.');

      const anchor = await row<ClassRow>(
        client,
        'SELECT id, name, ordinal, academic_year, branch_id, active FROM class WHERE id = $1',
        [first],
        'No such class.',
      );

      /*
       * Every class of that year and campus, and only those.
       *
       * Checked both ways. A list missing one leaves that class holding an
       * ordinal from the old scheme, so the result looks sorted and is not; a
       * list containing a class from another year or campus would renumber it
       * against a sequence it does not belong to. Either is silent, which is
       * why neither is allowed rather than tolerated.
       */
      const { rows: mine } = await client.query<{ id: string; name: string; ordinal: number }>(
        `SELECT id, name, ordinal FROM class
          WHERE academic_year = $1 AND branch_id = $2
          ORDER BY ordinal, name`,
        [anchor.academic_year, anchor.branch_id],
      );

      const here = new Set(mine.map((r) => r.id));
      const complete = wanted.length === here.size && wanted.every((id) => here.has(id));
      if (!complete) {
        throw new ConflictException(
          `That order has to name every class of ${anchor.academic_year} at this campus, and only those.`,
        );
      }

      await client.query(
        `UPDATE class AS c
            SET ordinal = o.position - 1
           FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, position)
          WHERE c.id = o.id`,
        [wanted],
      );

      audit({
        action: 'academic.classes_reordered',
        entityType: 'class',
        // The anchor stands for the set: audit_event names one entity, and the
        // before/after carry the orders that actually changed.
        entityId: anchor.id,
        before: { academicYear: anchor.academic_year, order: mine.map((r) => r.name) },
        after: {
          order: wanted.map((id) => mine.find((r) => r.id === id)?.name ?? id),
        },
      });

      return anchor.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * Deletes a class nothing hangs off.
   *
   * A class with sections refuses rather than cascading. The section rows carry
   * students, rooms and a class teacher, and a settings screen that silently
   * took fourteen sections and nine hundred placements with one click would be
   * the single most destructive control in this product. Retiring is the way
   * to take a class out of circulation; this is for a row typed by mistake.
   */
  async deleteClass(tenantId: string, id: string): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<ClassRow>(
        client,
        'SELECT id, name, ordinal, academic_year, branch_id, active FROM class WHERE id = $1',
        [id],
        'No such class.',
      );

      const { rows } = await client.query<{ sections: string }>(
        'SELECT count(*) AS sections FROM section WHERE class_id = $1',
        [id],
      );
      const sections = Number(rows[0]?.sections ?? 0);
      if (sections > 0) {
        throw new ConflictException(
          `${before.name} still has ${sections === 1 ? 'a section' : `${sections} sections`}. ` +
            'Remove them first, or retire the class to take it out of the pickers and keep its history.',
        );
      }

      await client.query('DELETE FROM class WHERE id = $1', [id]);

      audit({
        action: 'academic.class_deleted',
        entityType: 'class',
        entityId: id,
        before: { name: before.name, academicYear: before.academic_year, ordinal: before.ordinal },
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  // --------------------------------------------------------------- sections

  async createSection(
    tenantId: string,
    classId: string,
    body: CreateSection,
  ): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const parent = await row<ClassRow>(
        client,
        'SELECT id, name, ordinal, academic_year, branch_id, active FROM class WHERE id = $1',
        [classId],
        'No such class.',
      );

      await roomFree(client, parent.branch_id, parent.academic_year, body.room);

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO section (tenant_id, class_id, name, room, capacity, class_teacher_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         ON CONFLICT ON CONSTRAINT section_unique_per_class DO NOTHING
         RETURNING id`,
        [
          classId,
          body.name.trim(),
          body.room?.trim() || null,
          body.capacity ?? null,
          body.classTeacherId ?? null,
        ],
      );

      const created = rows[0];
      if (!created) {
        throw new ConflictException(`${parent.name} already has a section ${body.name.trim()}.`);
      }

      audit({
        action: 'academic.section_created',
        entityType: 'section',
        entityId: created.id,
        after: { classId, className: parent.name, name: body.name.trim(), room: body.room ?? null },
      });

      return parent.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * One section, by name, on every active class of the current year in every
   * campus the school has. A class that already has that name is skipped, so
   * running it twice makes nothing new. Each section made writes its own
   * audit_event in the same transaction: a failed audit write rolls all back.
   */
  async createSectionsForAll(body: BulkSections): Promise<BulkSectionsResult> {
    const name = body.name.trim();
    const year = currentAcademicYear();
    return this.db.mutate(async (client, audit) => {
      const classes = (
        await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM class WHERE academic_year = $1 AND active ORDER BY ordinal, name',
          [year],
        )
      ).rows;
      let created = 0;
      for (const c of classes) {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO section (tenant_id, class_id, name, capacity)
           VALUES (app_current_tenant_id(), $1, $2, $3)
           ON CONFLICT ON CONSTRAINT section_unique_per_class DO NOTHING
           RETURNING id`,
          [c.id, name, body.capacity ?? null],
        );
        const made = rows[0];
        if (!made) continue;
        created += 1;
        audit({
          action: 'academic.section_created',
          entityType: 'section',
          entityId: made.id,
          after: { classId: c.id, className: c.name, name, capacity: body.capacity ?? null, bulk: true, academicYear: year },
        });
      }
      // One summary row as well: a repeat that makes nothing is still a request
      // somebody made, and mutate() refuses a transaction that records nothing.
      audit({
        action: 'academic.sections_bulk_added',
        entityType: 'section',
        summary: `Section ${name} for every class of ${year}: ${created} added, ${classes.length - created} already had it`,
        after: { name, academicYear: year, created, skipped: classes.length - created },
      });
      return { created, skipped: classes.length - created };
    });
  }

  /**
   * Who may be made this section's class teacher (S4-WEB-121): staff of the
   * section's campus who can sign in, because class_teacher_id names a login -
   * a person with no login cannot open the register they would be in charge of.
   * Teaching staff first. Each says whether they already hold the class teacher
   * role, so the screen can offer it, and which other sections they already lead.
   * The current class teacher is listed even when they have no staff record.
   */
  async classTeacherOptions(tenantId: string, sectionId: string): Promise<ClassTeacherOptions> {
    return this.db.withTenant(tenantId, async (client) => {
      const section = await row<{ class_teacher_id: string | null; branch_id: string; academic_year: string }>(
        client,
        `SELECT sec.class_teacher_id, c.branch_id, c.academic_year
           FROM section sec JOIN class c ON c.id = sec.class_id
          WHERE sec.id = $1`,
        [sectionId],
        'No such section.',
      );

      const inForce = `g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())`;
      const { rows } = await client.query<{
        user_id: string; full_name: string; employee_no: string | null; designation: string | null; category: string | null;
        holds_role: boolean; class_teacher_of: string[];
      }>(
        `WITH candidates AS (
           SELECT st.user_id, st.full_name, st.employee_no, st.designation, st.category
             FROM staff st JOIN app_user u ON u.id = st.user_id
            WHERE st.branch_id = $1 AND st.status = 'active' AND u.status = 'active'
           UNION ALL
           SELECT u.id, u.full_name, NULL, NULL, NULL
             FROM app_user u
            WHERE u.id = $3
              AND NOT EXISTS (SELECT 1 FROM staff st WHERE st.user_id = u.id AND st.branch_id = $1 AND st.status = 'active')
         )
         SELECT DISTINCT ON (k.user_id) k.user_id, k.full_name, k.employee_no, k.designation, k.category,
                EXISTS (
                  SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
                   WHERE r.key = 'class_teacher' AND g.user_id = k.user_id AND ${inForce}
                     AND (g.branch_id IS NULL OR g.branch_id = $1)
                ) AS holds_role,
                ARRAY(
                  SELECT c2.name || ' ' || s2.name
                    FROM section s2 JOIN class c2 ON c2.id = s2.class_id
                   WHERE s2.class_teacher_id = k.user_id AND s2.id <> $4 AND s2.active
                     AND c2.academic_year = $2
                   ORDER BY c2.ordinal, c2.name, s2.name
                ) AS class_teacher_of
           FROM candidates k
          ORDER BY k.user_id, k.employee_no NULLS LAST`,
        [section.branch_id, section.academic_year, section.class_teacher_id, sectionId],
      );

      const role = await client.query<{ id: string }>("SELECT id FROM role WHERE key = 'class_teacher' LIMIT 1");
      const items = rows
        .map((r) => ({
          userId: r.user_id,
          fullName: r.full_name,
          employeeNo: r.employee_no,
          designation: r.designation,
          category: r.category,
          holdsRole: r.holds_role,
          classTeacherOf: r.class_teacher_of,
        }))
        .sort((a, b) => Number(b.category === 'teaching') - Number(a.category === 'teaching') || a.fullName.localeCompare(b.fullName));
      return { items, classTeacherRoleId: role.rows[0]?.id ?? null };
    });
  }

  async amendSection(tenantId: string, id: string, body: AmendSection): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<SectionRow & { academic_year: string; branch_id: string }>(
        client,
        `SELECT sec.id, sec.class_id, sec.name, sec.room, sec.capacity, sec.class_teacher_id,
                sec.active, '0' AS student_count, c.academic_year, c.branch_id
           FROM section sec JOIN class c ON c.id = sec.class_id
          WHERE sec.id = $1`,
        [id],
        'No such section.',
      );

      /*
       * `null` clears a field; absent leaves it alone.
       *
       * `?? before` would collapse the two, which is how an "unassign" button
       * quietly does nothing. `'classTeacherId' in body` looks like the way to
       * tell them apart and is not: class-transformer builds the DTO with every
       * declared property present, so `in` is true for a request that never
       * mentioned the field - and a rename silently unassigned the class
       * teacher. `undefined` is the only honest test, and it survives the trip
       * because JSON cannot express it: absent arrives undefined, an explicit
       * null arrives null.
       */
      const keep = <T>(sent: T | null | undefined, held: T | null): T | null =>
        sent === undefined ? held : sent;

      const next = {
        name: body.name?.trim() ?? before.name,
        room: body.room === undefined ? before.room : body.room?.trim() || null,
        capacity: keep(body.capacity, before.capacity),
        classTeacherId: keep(body.classTeacherId, before.class_teacher_id),
        active: body.active ?? before.active,
      };

      // Only when the room changes or a retired section comes back, so a
      // rename is not refused over a clash that predates this rule.
      if (next.active && (next.room !== before.room || !before.active)) {
        await roomFree(client, before.branch_id, before.academic_year, next.room, id);
      }

      await client.query(
        `UPDATE section
            SET name = $2, room = $3, capacity = $4, class_teacher_id = $5, active = $6
          WHERE id = $1`,
        [id, next.name, next.room, next.capacity, next.classTeacherId, next.active],
      );

      audit({
        action:
          next.active === before.active ? 'academic.section_amended' : 'academic.section_retired',
        entityType: 'section',
        entityId: id,
        before: {
          name: before.name,
          room: before.room,
          capacity: before.capacity,
          classTeacherId: before.class_teacher_id,
          active: before.active,
        },
        after: next,
      });

      // A new class teacher takes over the section's class groups, by trigger
      // (0306); this records the seats that moved beside the change.
      if (next.classTeacherId !== before.class_teacher_id) {
        await recordDiscussionSeats(
          client,
          audit,
          { entityType: 'section', entityId: id, branchId: before.branch_id },
          'a change of class teacher',
        );
      }

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /** Deletes a section nobody sits in. One that holds students refuses. */
  async deleteSection(tenantId: string, id: string): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<{
        id: string;
        name: string;
        class_id: string;
        academic_year: string;
        class_name: string;
      }>(
        client,
        `SELECT sec.id, sec.name, sec.class_id, c.academic_year, c.name AS class_name
           FROM section sec JOIN class c ON c.id = sec.class_id
          WHERE sec.id = $1`,
        [id],
        'No such section.',
      );

      /*
       * Every student, not only the enrolled ones.
       *
       * The count on screen is of enrolled children, because that is how full
       * the room is. This count is different on purpose: a leaver's record
       * still points at this section_id, and deleting the row underneath them
       * would strand the record even though nobody sits there. ON DELETE
       * RESTRICT would catch it as a 500; saying so is better.
       */
      const { rows } = await client.query<{ students: string }>(
        'SELECT count(*) AS students FROM student WHERE section_id = $1',
        [id],
      );
      const students = Number(rows[0]?.students ?? 0);
      if (students > 0) {
        throw new ConflictException(
          `${before.class_name} ${before.name} still holds ${students === 1 ? 'a student record' : `${students} student records`}. ` +
            'Move them to another section first, or retire this one.',
        );
      }

      await client.query('DELETE FROM section WHERE id = $1', [id]);

      audit({
        action: 'academic.section_deleted',
        entityType: 'section',
        entityId: id,
        before: { name: before.name, className: before.class_name, classId: before.class_id },
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  // --------------------------------------------------------------- subjects

  async createSubject(tenantId: string, body: CreateSubject): Promise<AcademicYearView> {
    await this.db.mutate(async (client, audit) => {
      const branchId = body.branchId ?? (await firstBranch(client));
      if (!branchId) throw new NotFoundException('This school has no campus to put a subject in.');

      const ordinal =
        body.ordinal ?? (await nextOrdinal(client, 'subject', body.academicYear, branchId));
      // Upper case, because a code is printed and "math", "Math" and "MATH"
      // are one subject that the unique constraint would happily store three
      // times.
      const code = body.code.trim().toUpperCase();

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal, exam_optional)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT subject_unique_per_year DO NOTHING
         RETURNING id`,
        [branchId, body.academicYear, code, body.name.trim(), ordinal, body.examOptional ?? false],
      );

      const created = rows[0];
      if (!created) {
        throw new ConflictException(
          `This campus already has a subject coded ${code} in ${body.academicYear}.`,
        );
      }

      audit({
        action: 'academic.subject_created',
        entityType: 'subject',
        entityId: created.id,
        after: { code, name: body.name.trim(), academicYear: body.academicYear, branchId, examOptional: body.examOptional ?? false },
      });
    });

    return this.view(tenantId, { academicYear: body.academicYear });
  }

  async amendSubject(tenantId: string, id: string, body: AmendSubject): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<SubjectRow>(
        client,
        `SELECT id, code, name, ordinal, academic_year, branch_id, active, exam_optional
           FROM subject WHERE id = $1`,
        [id],
        'No such subject.',
      );

      const next = {
        code: body.code?.trim().toUpperCase() ?? before.code,
        name: body.name?.trim() ?? before.name,
        ordinal: body.ordinal ?? before.ordinal,
        active: body.active ?? before.active,
        examOptional: body.examOptional ?? before.exam_optional,
      };

      await client.query(
        'UPDATE subject SET code = $2, name = $3, ordinal = $4, active = $5, exam_optional = $6 WHERE id = $1',
        [id, next.code, next.name, next.ordinal, next.active, next.examOptional],
      );

      audit({
        action:
          next.active === before.active ? 'academic.subject_amended' : 'academic.subject_retired',
        entityType: 'subject',
        entityId: id,
        before: {
          code: before.code,
          name: before.name,
          ordinal: before.ordinal,
          active: before.active,
          examOptional: before.exam_optional,
        },
        after: next,
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /** Deletes a subject no class takes. One that is taught refuses. */
  async deleteSubject(tenantId: string, id: string): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<SubjectRow>(
        client,
        `SELECT id, code, name, ordinal, academic_year, branch_id, active, exam_optional
           FROM subject WHERE id = $1`,
        [id],
        'No such subject.',
      );

      const { rows } = await client.query<{ classes: string }>(
        'SELECT count(*) AS classes FROM class_subject WHERE subject_id = $1',
        [id],
      );
      const classes = Number(rows[0]?.classes ?? 0);
      if (classes > 0) {
        throw new ConflictException(
          `${before.name} is taught to ${classes === 1 ? 'a class' : `${classes} classes`}. ` +
            'Take it off them first, or retire it.',
        );
      }

      await client.query('DELETE FROM subject WHERE id = $1', [id]);

      audit({
        action: 'academic.subject_deleted',
        entityType: 'subject',
        entityId: id,
        before: { code: before.code, name: before.name, academicYear: before.academic_year },
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * Which classes take a subject, replaced whole.
   *
   * A diff rather than delete-then-insert: a class that keeps the subject keeps
   * the periods a week the timetable creator gave it (S4-API-52); only classes
   * that stop taking it lose their row, and new ones arrive with no count.
   */
  async setSubjectClasses(
    tenantId: string,
    id: string,
    classIds: string[],
  ): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const subject = await row<SubjectRow>(
        client,
        `SELECT id, code, name, ordinal, academic_year, branch_id, active, exam_optional
           FROM subject WHERE id = $1`,
        [id],
        'No such subject.',
      );

      const wanted = [...new Set(classIds)];

      /*
       * The classes must be in the same year as the subject.
       *
       * Otherwise this screen would happily record that 2019-20's Grade 8 takes
       * next year's Physics, and the timetable would read it. RLS already keeps
       * it inside the school; the year is the narrowing RLS cannot do.
       */
      if (wanted.length) {
        const { rows } = await client.query<{ id: string }>(
          'SELECT id FROM class WHERE id = ANY($1::uuid[]) AND academic_year = $2',
          [wanted, subject.academic_year],
        );
        if (rows.length !== wanted.length) {
          throw new ConflictException(
            `Those classes are not all in ${subject.academic_year}, which is the year ${subject.name} belongs to.`,
          );
        }
      }

      const { rows: had } = await client.query<{ class_id: string }>(
        'SELECT class_id FROM class_subject WHERE subject_id = $1',
        [id],
      );

      await client.query('DELETE FROM class_subject WHERE subject_id = $1 AND NOT (class_id = ANY($2::uuid[]))', [
        id,
        wanted,
      ]);
      if (wanted.length) {
        await client.query(
          `INSERT INTO class_subject (tenant_id, class_id, subject_id)
           SELECT app_current_tenant_id(), c, $1 FROM unnest($2::uuid[]) AS c
           ON CONFLICT (class_id, subject_id) DO NOTHING`,
          [id, wanted],
        );
      }

      audit({
        action: 'academic.subject_classes_set',
        entityType: 'subject',
        entityId: id,
        before: { classIds: had.map((r) => r.class_id) },
        after: { classIds: wanted },
      });

      return subject.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  // ------------------------------------------------------------------ terms

  /**
   * Adds a term to a campus's year, after the last one unless the school
   * reorders it. The name is compared case-blind, because a kit finds its term
   * that way (kits.service) and "term 1" beside "Term 1" would be two rows it
   * cannot tell apart.
   */
  async createTerm(tenantId: string, body: CreateTerm): Promise<AcademicYearView> {
    await this.db.mutate(async (client, audit) => {
      const branchId = body.branchId ?? (await firstBranch(client));
      if (!branchId) throw new NotFoundException('This school has no campus to add a term to.');

      const name = body.name.trim();
      const dates = await termDates(client, {
        branchId,
        academicYear: body.academicYear,
        startsOn: body.startsOn ?? null,
        endsOn: body.endsOn ?? null,
      });
      await nameFree(client, branchId, body.academicYear, name);

      const { rows } = await client.query<{ id: string; ordinal: number }>(
        `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal, starts_on, ends_on)
         SELECT app_current_tenant_id(), $1, $2, $3, coalesce(max(ordinal), 0) + 1, $4::date, $5::date
           FROM academic_term WHERE branch_id = $1 AND academic_year = $2
         RETURNING id, ordinal`,
        [branchId, body.academicYear, name, dates.startsOn, dates.endsOn],
      );
      const created = rows[0];
      if (!created) throw new ConflictException('The term was not added.');

      audit({
        action: 'academic.term_created',
        entityType: 'academic_term',
        entityId: created.id,
        after: { name, academicYear: body.academicYear, branchId, ordinal: created.ordinal, ...dates },
      });
    });

    return this.view(tenantId, { academicYear: body.academicYear });
  }

  /** Renames a term or changes its dates; null for both dates clears them. */
  async amendTerm(tenantId: string, id: string, body: AmendTerm): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<TermRow>(
        client,
        `SELECT ${TERM_COLUMNS} FROM academic_term WHERE id = $1 FOR UPDATE`,
        [id],
        'No such term.',
      );

      const name = body.name?.trim() ?? before.name;
      if (name.toLowerCase() !== before.name.toLowerCase()) {
        await nameFree(client, before.branch_id, before.academic_year, name, id);
      }
      const dates = await termDates(
        client,
        {
          branchId: before.branch_id,
          academicYear: before.academic_year,
          startsOn: body.startsOn === undefined ? before.starts_on : body.startsOn,
          endsOn: body.endsOn === undefined ? before.ends_on : body.endsOn,
        },
        id,
      );

      await client.query(
        'UPDATE academic_term SET name = $2, starts_on = $3::date, ends_on = $4::date WHERE id = $1',
        [id, name, dates.startsOn, dates.endsOn],
      );

      audit({
        action: 'academic.term_amended',
        entityType: 'academic_term',
        entityId: id,
        before: { name: before.name, startsOn: before.starts_on, endsOn: before.ends_on },
        after: { name, ...dates },
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * The terms of one year and campus, renumbered from 1 in the order given.
   * Every term of that year and campus and only those, for the reasons
   * reorderClasses gives; one audit row for the one decision.
   */
  async reorderTerms(tenantId: string, ids: string[]): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const wanted = [...new Set(ids)];
      if (wanted.length !== ids.length) {
        throw new ConflictException('That order names the same term twice.');
      }
      const first = wanted[0];
      if (!first) throw new ConflictException('That order is empty.');

      const anchor = await row<TermRow>(
        client,
        `SELECT ${TERM_COLUMNS} FROM academic_term WHERE id = $1`,
        [first],
        'No such term.',
      );

      const { rows: mine } = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM academic_term
          WHERE academic_year = $1 AND branch_id = $2
          ORDER BY ordinal, name`,
        [anchor.academic_year, anchor.branch_id],
      );

      const here = new Set(mine.map((r) => r.id));
      const complete = wanted.length === here.size && wanted.every((id) => here.has(id));
      if (!complete) {
        throw new ConflictException(
          `That order has to name every term of ${anchor.academic_year} at this campus, and only those.`,
        );
      }

      await client.query(
        `UPDATE academic_term AS t
            SET ordinal = o.position
           FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, position)
          WHERE t.id = o.id`,
        [wanted],
      );

      audit({
        action: 'academic.terms_reordered',
        entityType: 'academic_term',
        entityId: anchor.id,
        before: { academicYear: anchor.academic_year, order: mine.map((r) => r.name) },
        after: { order: wanted.map((id) => mine.find((r) => r.id === id)?.name ?? id) },
      });

      return anchor.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  /**
   * Deletes a term nothing names. A kit handed out "for Term 2" keeps that
   * term, so the refusal says how many kits rather than surfacing the foreign key.
   */
  async deleteTerm(tenantId: string, id: string): Promise<AcademicYearView> {
    const year = await this.db.mutate(async (client, audit) => {
      const before = await row<TermRow>(
        client,
        `SELECT ${TERM_COLUMNS} FROM academic_term WHERE id = $1 FOR UPDATE`,
        [id],
        'No such term.',
      );

      const { rows } = await client.query<{ kits: string }>(
        'SELECT count(*) AS kits FROM inventory_kit WHERE term_id = $1',
        [id],
      );
      const kits = Number(rows[0]?.kits ?? 0);
      if (kits > 0) {
        throw new ConflictException(
          `${before.name} is named by ${kits === 1 ? 'a kit' : `${kits} kits`}. ` +
            'Move those kits to another term first, or rename this one.',
        );
      }

      await client.query('DELETE FROM academic_term WHERE id = $1', [id]);

      audit({
        action: 'academic.term_deleted',
        entityType: 'academic_term',
        entityId: id,
        before: {
          name: before.name,
          academicYear: before.academic_year,
          ordinal: before.ordinal,
          startsOn: before.starts_on,
          endsOn: before.ends_on,
        },
      });

      return before.academic_year;
    });

    return this.view(tenantId, { academicYear: year });
  }

  // ------------------------------------------------------------------ years

  /**
   * Starts a year from another's setup, all or nothing (S4-WEB-129).
   *
   * A year exists once something is in it, so this is how an earlier or a
   * later year begins without retyping fourteen classes and fifty sections.
   * Refused when the year already has classes at a campus being copied: two
   * setups merged would be a year nobody planned.
   */
  async copyYear(tenantId: string, body: CopyYear): Promise<AcademicYearView> {
    const consecutive = (y: string) => (Number(y.slice(0, 4)) + 1) % 100 === Number(y.slice(5, 7));
    if (!consecutive(body.from) || !consecutive(body.to)) {
      throw new UnprocessableEntityException('An academic year is two years in a row, like 2025-26.');
    }
    if (body.from === body.to) {
      throw new UnprocessableEntityException('A year is copied into a different year.');
    }

    await this.db.mutate(async (client, audit) => {
      const params: unknown[] = [body.from];
      let campus = '';
      if (body.branchId) {
        params.push(body.branchId);
        campus = 'AND branch_id = $2';
      }
      const { rows: classes } = await client.query<{ id: string; branch_id: string; name: string; ordinal: number }>(
        `SELECT id, branch_id, name, ordinal FROM class
          WHERE academic_year = $1 AND active ${campus} ORDER BY ordinal, name`,
        params,
      );
      if (!classes.length) {
        throw new UnprocessableEntityException(`${body.from} has no classes to copy.`);
      }
      const branchIds = [...new Set(classes.map((c) => c.branch_id))];

      const { rows: taken } = await client.query<{ name: string }>(
        `SELECT DISTINCT b.name FROM class c JOIN branch b ON b.id = c.branch_id
          WHERE c.academic_year = $1 AND c.branch_id = ANY($2::uuid[]) ORDER BY b.name`,
        [body.to, branchIds],
      );
      if (taken.length) {
        throw new ConflictException(
          `${body.to} already has classes at ${taken.map((t) => t.name).join(', ')}. ` +
            'Add to it there rather than copying a second setup over it.',
        );
      }

      const classMap = new Map<string, string>();
      for (const c of classes) {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4) RETURNING id`,
          [c.branch_id, body.to, c.name, c.ordinal],
        );
        classMap.set(c.id, rows[0]!.id);
      }

      const { rows: sections } = await client.query<{
        id: string;
        class_id: string;
        name: string;
        room: string | null;
        capacity: number | null;
      }>(
        'SELECT id, class_id, name, room, capacity FROM section WHERE class_id = ANY($1::uuid[]) AND active ORDER BY name',
        [[...classMap.keys()]],
      );
      const sectionMap = new Map<string, string>();
      for (const s of sections) {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO section (tenant_id, class_id, name, room, capacity)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4) RETURNING id`,
          [classMap.get(s.class_id), s.name, s.room, s.capacity],
        );
        sectionMap.set(s.id, rows[0]!.id);
      }

      const { rows: subjects } = await client.query<{
        id: string;
        branch_id: string;
        code: string;
        name: string;
        ordinal: number;
        exam_optional: boolean;
      }>(
        `SELECT id, branch_id, code, name, ordinal, exam_optional FROM subject
          WHERE academic_year = $1 AND active AND branch_id = ANY($2::uuid[]) ORDER BY ordinal, name`,
        [body.from, branchIds],
      );
      const subjectMap = new Map<string, string>();
      for (const s of subjects) {
        // A subject already started in the new year by hand is the one used.
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal, exam_optional)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT ON CONSTRAINT subject_unique_per_year DO UPDATE SET code = EXCLUDED.code
           RETURNING id`,
          [s.branch_id, body.to, s.code, s.name, s.ordinal, s.exam_optional],
        );
        subjectMap.set(s.id, rows[0]!.id);
      }

      const { rows: taught } = await client.query<{ class_id: string; subject_id: string; periods_per_week: number | null }>(
        'SELECT class_id, subject_id, periods_per_week FROM class_subject WHERE class_id = ANY($1::uuid[])',
        [[...classMap.keys()]],
      );
      let plans = 0;
      for (const t of taught) {
        const subjectId = subjectMap.get(t.subject_id);
        if (!subjectId) continue;
        await client.query(
          `INSERT INTO class_subject (tenant_id, class_id, subject_id, periods_per_week)
           VALUES (app_current_tenant_id(), $1, $2, $3)`,
          [classMap.get(t.class_id), subjectId, t.periods_per_week],
        );
        plans += 1;
      }

      const { rows: exceptions } = await client.query<{
        section_id: string;
        class_id: string;
        subject_id: string;
        taken: boolean;
        periods_per_week: number | null;
        branch_id: string;
      }>(
        `SELECT section_id, class_id, subject_id, taken, periods_per_week, branch_id
           FROM section_subject WHERE section_id = ANY($1::uuid[])`,
        [[...sectionMap.keys()]],
      );
      for (const x of exceptions) {
        const subjectId = subjectMap.get(x.subject_id);
        if (!subjectId) continue;
        await client.query(
          `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken, periods_per_week)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)`,
          [x.branch_id, sectionMap.get(x.section_id), classMap.get(x.class_id), subjectId, x.taken, x.periods_per_week],
        );
      }

      const { rowCount: terms } = await client.query(
        `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
         SELECT app_current_tenant_id(), t.branch_id, $2, t.name, t.ordinal
           FROM academic_term t
          WHERE t.academic_year = $1 AND t.branch_id = ANY($3::uuid[])
         ON CONFLICT ON CONSTRAINT academic_term_unique_per_year DO NOTHING`,
        [body.from, body.to, branchIds],
      );

      for (const branchId of branchIds) {
        const here = classes.filter((c) => c.branch_id === branchId);
        audit({
          action: 'academic.year_copied',
          entityType: 'branch',
          entityId: branchId,
          branchId,
          summary: `${body.to} started from ${body.from}: ${here.length} classes with their sections and subjects`,
          after: {
            from: body.from,
            to: body.to,
            classes: here.length,
            sections: sections.filter((s) => here.some((c) => classMap.has(c.id) && c.id === s.class_id)).length,
            subjects: subjects.filter((s) => s.branch_id === branchId).length,
            classSubjects: plans,
            terms: terms ?? 0,
          },
        });
      }
    });

    return this.view(tenantId, { academicYear: body.to });
  }

  // ---------------------------------------------------------------- helpers

  private async yearsOf(client: PoolClient): Promise<string[]> {
    const { rows } = await client.query<{ academic_year: string }>(
      `SELECT academic_year FROM class
        UNION
       SELECT academic_year FROM subject
        UNION
       SELECT academic_year FROM academic_term
        ORDER BY academic_year DESC`,
    );
    return rows.map((row) => row.academic_year);
  }
}

/**
 * The school's first campus.
 *
 * Most schools have exactly one, and making the form ask which of one is the
 * sort of question that teaches people to stop reading forms. Named `created_at`
 * order so the answer is stable rather than whatever the planner returns.
 */
async function firstBranch(client: PoolClient): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch ORDER BY created_at LIMIT 1',
  );
  return rows[0]?.id ?? null;
}

function termView(row: TermRow): AcademicTerm {
  return {
    id: row.id,
    name: row.name,
    ordinal: row.ordinal,
    academicYear: row.academic_year,
    branchId: row.branch_id,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
  };
}

/** No other term of the campus's year has this name, compared trimmed and case-blind. */
async function nameFree(
  client: PoolClient,
  branchId: string,
  academicYear: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT name FROM academic_term
      WHERE branch_id = $1 AND academic_year = $2 AND lower(btrim(name)) = lower($3)
        AND ($4::uuid IS NULL OR id <> $4::uuid)`,
    [branchId, academicYear, name, exceptId ?? null],
  );
  const taken = rows[0];
  if (taken) {
    throw new ConflictException(
      `This campus already has a term called ${taken.name} in ${academicYear}.`,
    );
  }
}

/**
 * A term's dates, checked: both or neither, in order, inside the academic year
 * (April to March - 2026-27 is 1 April 2026 to 31 March 2027), and not
 * overlapping another term of the campus's year. Overlap matters because
 * internal assessment counts each school day into one term (ADR-0034); a day in
 * two terms would be counted twice.
 *
 * The advisory lock serialises two people dating terms of one campus and year
 * at once, which a unique index cannot do for ranges.
 */
async function termDates(
  client: PoolClient,
  term: { branchId: string; academicYear: string; startsOn: string | null; endsOn: string | null },
  exceptId?: string,
): Promise<{ startsOn: string | null; endsOn: string | null }> {
  const { startsOn, endsOn } = term;
  if (startsOn === null && endsOn === null) return { startsOn, endsOn };
  if (startsOn === null || endsOn === null) {
    throw new ConflictException('A term needs both a first and a last day, or neither.');
  }
  if (endsOn < startsOn) {
    throw new ConflictException('A term cannot end before it starts.');
  }

  const first = Number(term.academicYear.slice(0, 4));
  const yearStarts = `${first}-04-01`;
  const yearEnds = `${first + 1}-03-31`;
  if (startsOn < yearStarts || endsOn > yearEnds) {
    throw new ConflictException(
      `A term of ${term.academicYear} has to fall between ${yearStarts} and ${yearEnds}.`,
    );
  }

  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `academic-term-dates:${term.branchId}:${term.academicYear}`,
  ]);
  const { rows } = await client.query<{ name: string }>(
    `SELECT name FROM academic_term
      WHERE branch_id = $1 AND academic_year = $2 AND starts_on IS NOT NULL
        AND starts_on <= $4::date AND ends_on >= $3::date
        AND ($5::uuid IS NULL OR id <> $5::uuid)
      ORDER BY ordinal LIMIT 1`,
    [term.branchId, term.academicYear, startsOn, endsOn, exceptId ?? null],
  );
  const clash = rows[0];
  if (clash) {
    throw new ConflictException(`Those dates overlap ${clash.name}. A school day belongs to one term.`);
  }
  return { startsOn, endsOn };
}

async function nextOrdinal(
  client: PoolClient,
  table: 'class' | 'subject',
  academicYear: string,
  branchId: string,
): Promise<number> {
  // The table name is not a parameter and cannot be: it is one of two literals
  // chosen by this module, never by a caller.
  const { rows } = await client.query<{ next: number }>(
    `SELECT coalesce(max(ordinal), -1) + 1 AS next FROM ${table}
      WHERE academic_year = $1 AND branch_id = $2`,
    [academicYear, branchId],
  );
  return rows[0]?.next ?? 0;
}

/**
 * One row, or a 404 in the school's own words.
 *
 * Zero rows is the answer for another school's id as well as for one that does
 * not exist, and the two must look identical from outside - a 404 that became a
 * 403 for the second case would confirm the id exists somewhere.
 */
/**
 * One room, one section: within a campus and a year, no two active sections
 * share a room. Compared trimmed and case-blind, because "room 14" and
 * "Room 14 " are the same door. A retired section gives its room back.
 *
 * The advisory lock serialises two clerks typing the same room at once; the
 * year lives on class, not section, so a unique index cannot say this.
 */
async function roomFree(
  client: PoolClient,
  branchId: string,
  academicYear: string,
  room: string | null | undefined,
  exceptSectionId?: string,
): Promise<void> {
  const wanted = room?.trim();
  if (!wanted) return;
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `section-room:${branchId}:${academicYear}:${wanted.toLowerCase()}`,
  ]);
  const { rows } = await client.query<{ class_name: string; name: string }>(
    `SELECT c.name AS class_name, sec.name
       FROM section sec JOIN class c ON c.id = sec.class_id
      WHERE c.branch_id = $1 AND c.academic_year = $2 AND sec.active
        AND lower(btrim(sec.room)) = lower($3)
        AND ($4::uuid IS NULL OR sec.id <> $4::uuid)
      LIMIT 1`,
    [branchId, academicYear, wanted, exceptSectionId ?? null],
  );
  const taken = rows[0];
  if (taken) {
    throw new ConflictException(
      `${wanted} is already ${taken.class_name} ${taken.name}'s room. Pick another room, or change that section's first.`,
    );
  }
}

async function row<T extends object>(
  client: PoolClient,
  sql: string,
  params: unknown[],
  missing: string,
): Promise<T> {
  const { rows } = await client.query<T>(sql, params);
  const first = rows[0];
  if (!first) throw new NotFoundException(missing);
  return first;
}

/**
 * The year an Indian school is in today.
 *
 * Only reached by a school with nothing on record at all - every other call
 * takes the newest year it actually has. The session runs April to March, so
 * anything before April belongs to the year that started last April.
 */
function currentAcademicYear(now = new Date()): string {
  const month = now.getUTCMonth(); // 0 = January
  const start = month >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export { currentAcademicYear };
