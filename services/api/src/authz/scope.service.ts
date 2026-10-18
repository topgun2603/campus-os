import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RowKind } from './permission.decorator';

/**
 * How each kind of row the guard is asked about finds its student, as the
 * FROM and WHERE of a query whose $2 is the id and whose student is `s`.
 */
const RESOLVES_TO_STUDENT: Record<RowKind, string> = {
  student: 'student s WHERE s.id = $2',
  certificate: 'certificate c JOIN student s ON s.id = c.student_id WHERE c.id = $2',
};

/**
 * Whether this request is a platform operator inside a school.
 *
 * Support holds no `role_grant` in the school it is helping, so every
 * question below - which campuses, which students - answers "none",
 * and a support session would see an empty console rather than the
 * problem it was opened to fix.
 *
 * Exported so that "where does support get its reach" is one grep and
 * two call sites: here, and the permission guard. What bounds it is
 * the grant - time-boxed, re-read on every request, endable, and
 * recorded in the school's own audit trail with the reason somebody
 * typed.
 */
export const isSupportSession = (): boolean => currentContext()?.impersonatedBy !== undefined;

/**
 * Whether a student placed here would be one this scope reaches.
 *
 * The same three answers studentFilter gives a row that exists - the school,
 * a whole campus, a named section - so admitting a child and then finding
 * them on the roster are one rule rather than two that can drift.
 * Guardianship is not one of them: being somebody's parent reaches that
 * child, not the room they sit in.
 *
 * `branchId` is the campus the place belongs to: the section's own when
 * there is a section, which is the one a branch grant is asked about.
 */
export function placementWithin(
  scope: StudentScope,
  place: { branchId: string; sectionId: string | null },
): boolean {
  if (scope.everyone) return true;
  if (scope.branchIds.includes(place.branchId)) return true;
  return place.sectionId !== null && scope.sectionIds.includes(place.sectionId);
}

/**
 * Which rows, as opposed to which modules.
 *
 * PermissionService answers "may this role touch attendance at all". This
 * answers "whose attendance" - a class teacher writes it for their own
 * sections, a parent reads it for their own children, a principal for the
 * school. Both have to agree before anything happens, and they fail
 * differently on purpose: one is "you may not do this", the other is "not for
 * them".
 *
 * Everything here is expressed in terms of students, because in a school
 * almost every row is about one. Attendance, marks, invoices and bus boardings
 * are all reached through the same question.
 */
export interface StudentScope {
  /** No narrowing at all: a grant with no branch and no scope. */
  readonly everyone: boolean;
  /** Whole branches, from grants that named one and narrowed no further. */
  readonly branchIds: readonly string[];
  /** Sections, from {"own_sections": true} and {"class_ids": [...]}. */
  readonly sectionIds: readonly string[];
  /** Their own children, which no role grants and no role can take away. */
  readonly guardianOf: boolean;
}

@Injectable()
export class ScopeService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Which campuses somebody belongs to.
   *
   * Deliberately not the same question as studentScope. A class teacher's
   * grant names a campus and then narrows to their own sections: the sections
   * are which students they reach, the campus is where they work. A header
   * that used the student narrowing would show them no campus at all, which is
   * how this was found - the tests had a branch grant with no scope on it and
   * never asked.
   */
  async branchReach(
    tenantId: string,
    userId: string,
  ): Promise<{ everyone: boolean; branchIds: string[] }> {
    // Support works across the campuses of the school it opened. A
    // session that could only see one would be a session that cannot
    // find the problem.
    if (isSupportSession()) return { everyone: true, branchIds: [] };

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string | null }>(
        `SELECT DISTINCT branch_id FROM role_grant
          WHERE user_id = $1
            AND valid_from <= now()
            AND (valid_until IS NULL OR valid_until > now())`,
        [userId],
      );

      return {
        // A grant with no branch is a grant across the school, whatever else
        // it narrows.
        everyone: rows.some((r) => r.branch_id === null),
        branchIds: rows.filter((r) => r.branch_id !== null).map((r) => r.branch_id as string),
      };
    });
  }

  /**
   * Works out how far someone reaches, from their live grants.
   *
   * Read rather than taken from the token: a grant narrowed this morning
   * should narrow this morning, and the branches claim in an access token is
   * up to fifteen minutes old.
   */
  async studentScope(tenantId: string, userId: string): Promise<StudentScope> {
    /*
     * Support reaches every child in the school it opened.
     *
     * The narrowest thing that works: "a parent says their daughter's
     * invoice is wrong" cannot be looked at through a scope that
     * contains no children. Bounded by the grant rather than by the
     * scope, and every row read is inside one school - row level
     * security still applies, because the token names that school and
     * nothing widens it.
     */
    if (isSupportSession()) {
      return { everyone: true, branchIds: [], sectionIds: [], guardianOf: false };
    }

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: grants } = await client.query<{
        branch_id: string | null;
        scope: { own_sections?: boolean; class_ids?: string[]; own_children?: boolean } | null;
      }>(
        `SELECT branch_id, scope FROM role_grant
          WHERE user_id = $1
            AND valid_from <= now()
            AND (valid_until IS NULL OR valid_until > now())`,
        [userId],
      );

      const branchIds = new Set<string>();
      const classIds = new Set<string>();
      let everyone = false;
      let ownSections = false;

      for (const grant of grants) {
        const scope = grant.scope;
        if (!scope) {
          // No narrowing. A branch grant reaches that branch; a grant with no
          // branch reaches the school.
          if (grant.branch_id) branchIds.add(grant.branch_id);
          else everyone = true;
          continue;
        }
        // A grant that names a scope contributes only what the scope names.
        // own_children adds nothing here: guardianship is looked up below and
        // holds whether or not a role says so. What it does is stop the grant
        // falling back to its branch, which is the whole point of writing it.
        if (scope.own_sections) ownSections = true;
        for (const id of scope.class_ids ?? []) classIds.add(id);
      }

      const sectionIds = new Set<string>();
      if (ownSections || classIds.size) {
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM section
            WHERE ($1::boolean AND class_teacher_id = $2)
               OR class_id = ANY($3::uuid[])`,
          [ownSections, userId, [...classIds]],
        );
        for (const row of rows) sectionIds.add(row.id);
      }

      const { rows: guardian } = await client.query<{ present: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM student_guardian WHERE user_id = $1) AS present',
        [userId],
      );

      return {
        everyone,
        branchIds: [...branchIds],
        sectionIds: [...sectionIds],
        guardianOf: guardian[0]?.present ?? false,
      };
    });
  }

  /**
   * Whether one particular student is within reach.
   *
   * One EXISTS query rather than fetching the scope and comparing in
   * JavaScript: the guard runs on every request that names a student, and the
   * database can answer this without materialising anything.
   */
  async canReachStudent(tenantId: string, userId: string, studentId: string): Promise<boolean> {
    return this.canReach('student', tenantId, userId, studentId);
  }

  /**
   * Whether the row a route names is within reach, whatever kind of row it is.
   *
   * The guard's one question. Every kind is a way of naming a student - a
   * certificate is a statement about one - so every kind is answered by the
   * same predicate, applied to the student the row resolves to. A row that
   * resolves to nobody (an id never issued, another school's under row level
   * security) is out of reach like any other, and the guard cannot tell the
   * caller which it was.
   */
  async canReach(kind: RowKind, tenantId: string, userId: string, id: string): Promise<boolean> {
    // Fixed fragments chosen by kind, never by the request: the id is $2.
    const subject = RESOLVES_TO_STUDENT[kind];
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ reachable: boolean }>(
        `WITH grants AS (
           SELECT branch_id, scope FROM role_grant
            WHERE user_id = $1
              AND valid_from <= now()
              AND (valid_until IS NULL OR valid_until > now())
         )
         SELECT EXISTS (
           SELECT 1 FROM ${subject}
              AND (
                -- the whole school
                EXISTS (SELECT 1 FROM grants g WHERE g.branch_id IS NULL AND g.scope IS NULL)
                -- a whole branch
                OR EXISTS (
                  SELECT 1 FROM grants g
                   WHERE g.scope IS NULL AND g.branch_id = s.branch_id
                )
                -- the sections this person is class teacher of
                OR EXISTS (
                  SELECT 1 FROM grants g
                    JOIN section sec ON sec.id = s.section_id
                   WHERE (g.scope -> 'own_sections')::boolean IS TRUE
                     AND sec.class_teacher_id = $1
                )
                -- named classes
                OR EXISTS (
                  SELECT 1 FROM grants g
                    JOIN section sec ON sec.id = s.section_id
                   WHERE sec.class_id::text = ANY (
                     SELECT jsonb_array_elements_text(coalesce(g.scope -> 'class_ids', '[]'::jsonb))
                   )
                )
                -- their own child, which is not a role and cannot be revoked
                -- by changing one
                OR EXISTS (
                  SELECT 1 FROM student_guardian sg
                   WHERE sg.student_id = s.id AND sg.user_id = $1
                )
              )
         ) AS reachable`,
        [userId, id],
      );
      return rows[0]?.reachable ?? false;
    });
  }

  /**
   * Whether somebody may put a student in this place: admit one there, import
   * one there, or move one there.
   *
   * The roster's own rule, asked of a row that does not exist yet. A grant
   * that reaches a section reaches the students placed in it; only a grant
   * that reaches the whole campus reaches a student with no section at all,
   * so a class teacher cannot admit a child into a room that is not theirs,
   * and cannot admit one "unplaced" and so outside every class teacher's
   * reach including their own.
   *
   * A place that names nobody's section - another school's, a typo, an id
   * that was never issued - is out of reach like any other: row level
   * security makes another school's look exactly like one that does not
   * exist, and the guard answers both the way it answers another section.
   */
  async canPlace(
    tenantId: string,
    userId: string,
    place: { branchId?: string; sectionId?: string },
  ): Promise<boolean> {
    if (!place.sectionId && !place.branchId) return false;

    const resolved = await this.db.withTenant(tenantId, async (client) => {
      if (place.sectionId) {
        const { rows } = await client.query<{ branch_id: string }>(
          `SELECT c.branch_id FROM section sec JOIN class c ON c.id = sec.class_id
            WHERE sec.id = $1`,
          [place.sectionId],
        );
        const found = rows[0];
        return found ? { branchId: found.branch_id, sectionId: place.sectionId } : null;
      }
      const { rows } = await client.query<{ id: string }>('SELECT id FROM branch WHERE id = $1', [
        place.branchId,
      ]);
      const found = rows[0];
      return found ? { branchId: found.id, sectionId: null } : null;
    });
    if (!resolved) return false;

    return placementWithin(await this.studentScope(tenantId, userId), resolved);
  }

  /**
   * A WHERE fragment for listing students, and the parameters it needs.
   *
   * Returned as SQL rather than as a list of ids because a school has thousands
   * of students and a principal reaches all of them: `id IN (…)` would put the
   * whole roll through the application on every page of every list.
   *
   * `alias` is the table alias the caller used, so this composes with whatever
   * query it is being dropped into.
   */
  studentFilter(scope: StudentScope, userId: string, alias = 'student'): { sql: string; params: unknown[] } {
    if (scope.everyone) return { sql: 'TRUE', params: [] };

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (scope.branchIds.length) {
      params.push(scope.branchIds);
      clauses.push(`${alias}.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (scope.sectionIds.length) {
      params.push(scope.sectionIds);
      clauses.push(`${alias}.section_id = ANY($${params.length}::uuid[])`);
    }
    if (scope.guardianOf) {
      params.push(userId);
      clauses.push(
        `EXISTS (SELECT 1 FROM student_guardian sg WHERE sg.student_id = ${alias}.id AND sg.user_id = $${params.length})`,
      );
    }

    // Nobody in scope. FALSE rather than an empty WHERE, which would be TRUE
    // and hand over the school.
    if (!clauses.length) return { sql: 'FALSE', params: [] };

    return { sql: `(${clauses.join(' OR ')})`, params };
  }
}
