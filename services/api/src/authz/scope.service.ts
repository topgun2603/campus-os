import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';

/** The row kinds the student rule answers for: a student, or a row about one. */
export type StudentRowKind = 'student' | 'certificate' | 'mandate' | 'debit' | 'invoice';

/**
 * How each kind of student row finds its student, as the FROM and WHERE of a
 * query whose $2 is the id and whose student is `s`.
 */
const RESOLVES_TO_STUDENT: Record<StudentRowKind, string> = {
  student: 'student s WHERE s.id = $2',
  certificate: 'certificate c JOIN student s ON s.id = c.student_id WHERE c.id = $2',
  // A UPI AutoPay mandate is one family's authorisation for one child.
  mandate: 'payment_mandate m JOIN student s ON s.id = m.student_id WHERE m.id = $2',
  // A debit is taken under a mandate, so it is that child's too.
  debit: `mandate_debit d
            JOIN payment_mandate m ON m.id = d.mandate_id
            JOIN student s ON s.id = m.student_id
           WHERE d.id = $2`,
  // A bill is one child's (invoice.student_id is NOT NULL), so paying it is
  // reached exactly when the child is (S2-PAY-08).
  invoice: 'invoice i JOIN student s ON s.id = i.student_id WHERE i.id = $2',
};

/**
 * The grant a reach is asked through: the module a route needs, and the level.
 *
 * Every module, not only money (S3-API-47). The guard records the route's own
 * requirement for the request (see reachThrough), and every reach asked in
 * that request - the guard's row checks, its placement check and the lists a
 * service narrows - is asked through the grants that carry it, unless the
 * caller names another module explicitly, as the dashboard's fees tile does.
 * A teacher who is also a parent writes attendance and marks through the
 * staff grant, which carries W, and not for their own child in another
 * section through the parent grant, which carries R; and reads what only the
 * staff role carries without the parent grant's guardianship answering for it.
 *
 * A person's grants are not one pool. A teacher who is also a parent holds a
 * staff grant and a parent grant, often at the same campus, and each carries
 * its own role's cells and its own scope. Reach asked with an access answers
 * from the grants whose role holds that module at that level or above, and
 * from nothing else - so the parent grant's R on invoicing_payments reaches
 * what its own_children scope names, and the staff grant, which carries no
 * such cell, adds nothing to it (S3-API-43). The union is what let a
 * teacher-parent read every payment at their campus through the parent path.
 *
 * Which grant carries which cell is role_permission's rows and each grant's
 * scope; no role is named here.
 */
export interface GrantAccess {
  readonly module: string;
  readonly level: 'R' | 'W' | 'A';
}

/**
 * The requirement of the route a request is answering, keyed by the request's
 * own context object - one per request, so nothing is shared between two.
 * A WeakMap rather than a field on RequestContext: the context is built by
 * the middleware before any guard has read the route.
 */
const ROUTE_ACCESS = new WeakMap<object, GrantAccess>();

/**
 * Records, for the rest of this request, the module and level its route needs.
 *
 * Called by the permission guard once it knows the requirement. Outside a
 * guarded request - a websocket event, a workflow activity, a route that
 * declares no module - nothing is recorded and reach is the union of the live
 * grants, as it always was for those.
 */
export function reachThrough(access: GrantAccess): void {
  const context = currentContext();
  if (context) ROUTE_ACCESS.set(context, { module: access.module, level: access.level });
}

/** The access recorded for this request by reachThrough, if any. */
const routeAccess = (): GrantAccess | undefined => {
  const context = currentContext();
  return context ? ROUTE_ACCESS.get(context) : undefined;
};

/** The levels that satisfy a requirement: A implies W implies R. */
const AT_LEAST: Record<GrantAccess['level'], readonly string[]> = {
  R: ['R', 'W', 'A'],
  W: ['W', 'A'],
  A: ['A'],
};

/**
 * The caller's live grants, as a CTE named `grants`; the caller is $1.
 *
 * With `carrying`, only the grants whose role holds the module named by
 * $<at> at one of the levels in the parameter after it - the grants that
 * allowed the call. See GrantAccess. `at` is 3 where $2 is a row id.
 */
const liveGrants = (carrying: boolean, at = 3): string => `grants AS (
           SELECT g.branch_id, g.scope FROM role_grant g
            WHERE g.user_id = $1
              AND g.valid_from <= now()
              AND (g.valid_until IS NULL OR g.valid_until > now())${
                carrying
                  ? `
              AND EXISTS (
                SELECT 1 FROM role_permission p
                 WHERE p.role_id = g.role_id AND p.tenant_id = g.tenant_id
                   AND p.module = $${at}
                   AND p.level = ANY ($${at + 1}::text[])
                   AND app_tenant_has_module(g.tenant_id, p.module)
              )`
                  : ''
              }
         )`;

/**
 * Whether the student `s` is within the reach of the caller ($1), given the
 * `grants` CTE above. The roster's one rule, written once so that every kind
 * of row about a student asks it in the same words.
 *
 * With `fromGrants`, being the child's guardian or the child reaches them only
 * through a grant in `grants` that names own_children or own_record: the
 * family's reach belongs to the grant that carries the cell, as every other
 * reach does. Without it, both hold whatever the grants say, as they always
 * have for the routes that do not ask through a grant.
 */
const studentReached = (fromGrants: boolean): string => `(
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
                OR (${
                  fromGrants
                    ? `EXISTS (
                      SELECT 1 FROM grants g WHERE (g.scope -> 'own_children')::boolean IS TRUE
                    ) AND `
                    : ''
                }EXISTS (
                  SELECT 1 FROM student_guardian sg
                   WHERE sg.student_id = s.id AND sg.user_id = $1
                ))
                -- their own record: this login is the child's own (0044).
                -- Not a classmate's, not a sibling's - one row, by its user_id
                OR (${
                  fromGrants
                    ? `EXISTS (
                      SELECT 1 FROM grants g WHERE (g.scope -> 'own_record')::boolean IS TRUE
                    ) AND `
                    : ''
                }s.user_id = $1)
              )`;

/** The parameters a carrying grants CTE reads: the module, then the levels. */
const accessParams = (access?: GrantAccess): unknown[] =>
  access ? [access.module, AT_LEAST[access.level]] : [];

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
 *
 * Not when the operator is acting as one named user (S4-PLT-03): that
 * session holds the user's own grants and reaches exactly what they do,
 * so nothing is widened for it. `isImpersonated` is the question for
 * refusals, which apply to both kinds.
 */
export const isSupportSession = (): boolean => {
  const context = currentContext();
  return context?.impersonatedBy !== undefined && context.actingAs === undefined;
};

/** Any platform operator inside a school: a support session, or acting as a user. */
export const isImpersonated = (): boolean => currentContext()?.impersonatedBy !== undefined;

/**
 * Whether a student placed here would be one this scope reaches.
 *
 * The same three answers studentFilter gives a row that exists - the school,
 * a whole campus, a named section - so admitting a child and then finding
 * them on the roster are one rule rather than two that can drift.
 * Guardianship is not one of them: being somebody's parent reaches that
 * child, not the room they sit in. Nor is being the pupil: a child reaches
 * their own record, not a place to put somebody else.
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
  /**
   * Their own record: the student whose login this is (student.user_id).
   *
   * A pupil's reach, and the same kind of fact as guardianship - being the
   * child is recorded on the student row, not granted by a role - so it is
   * read from there whatever the grant says. The grant's `own_record` is what
   * stops a pupil's grant falling back to its branch (S3-API-15).
   */
  readonly ownRecord: boolean;
}

/**
 * Whose staff records somebody reaches: whole campuses, or the school.
 *
 * The student rule has five answers - the school, a campus, a section, one's
 * own child, one's own record as a pupil - and only the first two mean
 * anything for a member of staff. A teacher is employed by a campus, not
 * enrolled in a section: `own_sections` and `class_ids` say which children a
 * grant covers, and nobody on the register is in a section to be covered by
 * them. So a grant that narrows to sections or classes, or to one's own
 * children or one's own record, reaches no staff at all,
 * rather than falling back to its campus - falling back would let a class
 * teacher's grant, written to narrow, read the payroll of everybody they work
 * beside. Only a grant that names no scope reaches staff: across the school
 * with no branch on it, or across its campus with one.
 *
 * Nor does anybody reach their own record by being on it. Every staff route
 * sits behind staff_hr_payroll, the same module that writes salary lines, so
 * "yourself" here would let a clerk whose grant covers nobody raise their own
 * pay. A teacher applying for their own leave is a self-service route with
 * its own permission when it is built, not a hole in this one.
 *
 * Reach, not permission: who may read or write payroll at all is still the
 * role's cell on staff_hr_payroll. As with students, inside a guarded request
 * a person's reach comes only from the live grants whose role carries the
 * route's module at its level (S3-API-47), not from every grant they hold.
 */
export interface StaffScope {
  /** A grant with no branch and no scope: every campus. */
  readonly everyone: boolean;
  /** Campuses from grants that named one and narrowed no further. */
  readonly branchIds: readonly string[];
}

/** Whether a staff record on this campus is one this scope reaches. */
export function staffWithin(scope: StaffScope, branchId: string): boolean {
  return scope.everyone || scope.branchIds.includes(branchId);
}

/** The row kinds the staff rule answers for. */
export type StaffRowKind = 'staff' | 'leave_request' | 'payroll_run';

/**
 * How each kind of staff row is walked back to the campus it belongs to.
 *
 * Constant SQL, chosen by kind and never built from the request. Each finds
 * nothing for an id at another school - row level security hides it - and
 * nothing for an id that was never issued, and both read as out of reach.
 */
const STAFF_ROW_CAMPUS: Record<StaffRowKind, string> = {
  staff: 'SELECT branch_id FROM staff WHERE id = $1',
  leave_request: `SELECT s.branch_id FROM leave_request l JOIN staff s ON s.id = l.staff_id
                   WHERE l.id = $1`,
  payroll_run: 'SELECT branch_id FROM payroll_run WHERE id = $1',
};

/** The row kinds the campus rule answers for. */
export type CampusRowKind =
  | 'application'
  | 'branch'
  | 'class'
  | 'exam'
  | 'exam_paper'
  | 'section'
  | 'period'
  | 'timetable_entry'
  | 'substitution'
  | 'timetable_proposal'
  | 'careers_posting'
  | 'careers_application';

/**
 * How each kind of campus row is walked back to its campus. Constant SQL, as
 * above, and as above an id at another school or nowhere finds nothing.
 *
 * The timetable's rows are all campus rows: a bell schedule, a lesson, a
 * cover and a proposed week each belong to one campus, and whoever runs that
 * campus's timetable reaches them. A section is here for the lesson being
 * written into it - the section's campus is the lesson's.
 */
const CAMPUS_ROW_CAMPUS: Record<CampusRowKind, string> = {
  application: 'SELECT branch_id FROM admission_application WHERE id = $1',
  branch: 'SELECT id AS branch_id FROM branch WHERE id = $1',
  class: 'SELECT branch_id FROM class WHERE id = $1',
  // An exam is one class's, and a paper one exam's (S3-API-02).
  exam: 'SELECT c.branch_id FROM exam e JOIN class c ON c.id = e.class_id WHERE e.id = $1',
  exam_paper: `SELECT c.branch_id FROM exam_paper p
                 JOIN exam e ON e.id = p.exam_id
                 JOIN class c ON c.id = e.class_id
                WHERE p.id = $1`,
  section: 'SELECT branch_id FROM section WHERE id = $1',
  period: 'SELECT branch_id FROM period WHERE id = $1',
  timetable_entry: 'SELECT branch_id FROM timetable_entry WHERE id = $1',
  substitution: 'SELECT branch_id FROM substitution WHERE id = $1',
  timetable_proposal: 'SELECT branch_id FROM timetable_proposal WHERE id = $1',
  // A job is offered at one campus, and an application is to that job (S4-API-49).
  careers_posting: 'SELECT branch_id FROM careers_posting WHERE id = $1',
  careers_application: 'SELECT branch_id FROM careers_application WHERE id = $1 AND tenant_id = app_current_tenant_id()',
};

/** Whether a row kind is answered by the campus rule. */
export const isCampusRowKind = (kind: string): kind is CampusRowKind =>
  Object.prototype.hasOwnProperty.call(CAMPUS_ROW_CAMPUS, kind);

/**
 * A payroll workflow's id: `payroll:<tenant>:<campus>:<YYYY-MM>`, as
 * Workflows.startPayrollRun builds it. The month is checked here so that a
 * thirteenth month is a string that names nothing rather than a cast error.
 */
const UUID_PART = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PAYROLL_WORKFLOW = new RegExp(
  `^payroll:(${UUID_PART}):(${UUID_PART}):(\\d{4}-(?:0[1-9]|1[0-2]))$`,
  'i',
);

@Injectable()
export class ScopeService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The payroll run a payroll workflow's id names, or null when it names none.
   *
   * The workflow is the run's monthly draft, so its state is reached exactly
   * as the run is: by the run's campus. A workflow id lives in Temporal, which
   * has no row level security, so the tenant in it is checked against the
   * caller's here. Otherwise another school's id carrying one of this school's
   * campuses would resolve to this school's run, and the caller would be
   * handed the other school's workflow. A run not yet drafted, an id at
   * another school and a string that is not a workflow id all come back null,
   * and the guard refuses all three alike.
   */
  async payrollRunOfWorkflow(tenantId: string, workflowId: string): Promise<string | null> {
    const parts = PAYROLL_WORKFLOW.exec(workflowId);
    if (!parts) return null;
    const [, tenant, branchId, month] = parts;
    if (!tenant || tenant.toLowerCase() !== tenantId.toLowerCase()) return null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM payroll_run WHERE branch_id = $1 AND period = $2::date',
        [branchId, `${month}-01`],
      );
      return rows[0]?.id ?? null;
    });
  }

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
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<{ everyone: boolean; branchIds: string[] }> {
    // Support works across the campuses of the school it opened. A
    // session that could only see one would be a session that cannot
    // find the problem.
    if (isSupportSession()) return { everyone: true, branchIds: [] };

    // Inside a guarded request, the campuses of the grants that carry the
    // route's module (S3-API-47): a grant whose role holds nothing on it does
    // not put its campus within reach.
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string | null }>(
        `WITH ${liveGrants(access !== undefined, 2)}
         SELECT DISTINCT branch_id FROM grants`,
        [userId, ...accessParams(access)],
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
   *
   * With `access`, only the grants that carry that module at that level are
   * counted, and guardianship and being the pupil count only through one of
   * them that names own_children or own_record (S3-API-43). A list of money
   * narrowed for a teacher who is also a parent is then their children's,
   * not their campus's: the staff grant that reaches the campus holds no cell
   * on the money. See GrantAccess.
   *
   * Without `access`, inside a guarded request, the route's own requirement
   * is the access (S3-API-47); outside one, every live grant counts.
   */
  async studentScope(
    tenantId: string,
    userId: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<StudentScope> {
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
      return { everyone: true, branchIds: [], sectionIds: [], guardianOf: false, ownRecord: false };
    }

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: grants } = await client.query<{
        branch_id: string | null;
        scope: {
          own_sections?: boolean;
          class_ids?: string[];
          own_children?: boolean;
          own_record?: boolean;
        } | null;
      }>(
        `WITH ${liveGrants(access !== undefined, 2)}
         SELECT branch_id, scope FROM grants`,
        [userId, ...accessParams(access)],
      );

      const branchIds = new Set<string>();
      const classIds = new Set<string>();
      let everyone = false;
      let ownSections = false;
      let ownChildren = false;
      let ownRecordGrant = false;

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
        // own_children and own_record add nothing here: guardianship and being
        // the child are looked up below and hold whether or not a role says
        // so. What they do is stop the grant falling back to its branch, which
        // is the whole point of writing them.
        if (scope.own_sections) ownSections = true;
        if (scope.own_children) ownChildren = true;
        if (scope.own_record) ownRecordGrant = true;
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

      const { rows: own } = await client.query<{ guardian: boolean; pupil: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM student_guardian WHERE user_id = $1) AS guardian,
                EXISTS (SELECT 1 FROM student WHERE user_id = $1) AS pupil`,
        [userId],
      );

      return {
        everyone,
        branchIds: [...branchIds],
        sectionIds: [...sectionIds],
        // Asked through a grant, the family's reach is that grant's scope.
        guardianOf: (own[0]?.guardian ?? false) && (!access || ownChildren),
        ownRecord: (own[0]?.pupil ?? false) && (!access || ownRecordGrant),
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
    return this.canReachStudentRow('student', tenantId, userId, studentId);
  }

  /**
   * Whether a row about a student is within reach: the student, or a
   * certificate about them.
   *
   * Every kind is answered by the same predicate, applied to the student the
   * row resolves to. A row that resolves to nobody (an id never issued,
   * another school's under row level security) is out of reach like any
   * other, and the guard cannot tell the caller which it was.
   */
  async canReachStudentRow(
    kind: StudentRowKind,
    tenantId: string,
    userId: string,
    id: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<boolean> {
    // Fixed fragments chosen by kind, never by the request: the id is $2.
    const subject = RESOLVES_TO_STUDENT[kind];
    const carrying = access !== undefined;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ reachable: boolean }>(
        `WITH ${liveGrants(carrying)}
         SELECT EXISTS (
           SELECT 1 FROM ${subject}
              AND ${studentReached(carrying)}
         ) AS reachable`,
        [userId, id, ...accessParams(access)],
      );
      return rows[0]?.reachable ?? false;
    });
  }

  /**
   * Whether one payment is within reach (S2-PAY-10).
   *
   * A payment belongs to a bill, a mandate or a course order (0043's
   * `payment_belongs_to_something`), and is reached by whichever it is:
   *
   *   a bill's or a mandate's is the child's, and reached exactly as the
   *   child is - a guardian their own children's, a class teacher their
   *   sections', the office its campus;
   *
   *   a course order's is reached by the person who placed the order - the
   *   checkout that opened it - as the order itself is (PurchasesService.get);
   *
   *   and any of them by a grant that names no scope across the school or
   *   the payment's own campus, which is how the office reads a payment that
   *   is about no one child.
   *
   * One answer for another family's payment, another school's and an id
   * that names no payment, so the route cannot be used to ask which exist.
   *
   * With `access`, each of those is asked only of the grants that carry the
   * cell the route needs (S3-API-43): a teacher who is also a parent reads
   * through the parent grant their own children's payments, and their staff
   * grant - no scope, at the same campus, and no cell on payments - is not
   * the office.
   */
  async canReachPayment(
    tenantId: string,
    userId: string,
    id: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<boolean> {
    const carrying = access !== undefined;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ reachable: boolean }>(
        `WITH ${liveGrants(carrying)}
         SELECT EXISTS (
           SELECT 1 FROM payment p
             LEFT JOIN invoice i ON i.id = p.invoice_id
             LEFT JOIN payment_mandate m ON m.id = p.mandate_id
             LEFT JOIN course_order o ON o.id = p.course_order_id
             LEFT JOIN student s ON s.id = coalesce(i.student_id, m.student_id)
            WHERE p.id = $2
              AND (
                -- the office, at the payment's own campus or across the school
                EXISTS (
                  SELECT 1 FROM grants g
                   WHERE g.scope IS NULL
                     AND (g.branch_id IS NULL OR g.branch_id = p.branch_id)
                )
                -- the person whose checkout opened a course order
                OR (o.buyer_user_id = $1${carrying ? ' AND EXISTS (SELECT 1 FROM grants)' : ''})
                -- the child a bill or a mandate is about, as the child is
                OR (s.id IS NOT NULL AND ${studentReached(carrying)})
              )
         ) AS reachable`,
        [userId, id, ...accessParams(access)],
      );
      return rows[0]?.reachable ?? false;
    });
  }

  /**
   * Which campuses' staff somebody reaches, from their live grants.
   *
   * Not branchReach, which is where somebody works: a class teacher works at
   * a campus and reaches none of its payroll. See StaffScope for the rule.
   */
  async staffScope(
    tenantId: string,
    userId: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<StaffScope> {
    // Support reaches the register of the school it opened, as it reaches
    // the roll - bounded by the grant, and inside one school by RLS.
    if (isSupportSession()) return { everyone: true, branchIds: [] };

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string | null }>(
        `WITH ${liveGrants(access !== undefined, 2)}
         SELECT DISTINCT branch_id FROM grants WHERE scope IS NULL`,
        [userId, ...accessParams(access)],
      );
      return {
        everyone: rows.some((r) => r.branch_id === null),
        branchIds: rows.filter((r) => r.branch_id !== null).map((r) => r.branch_id as string),
      };
    });
  }

  /**
   * Whether one staff row - a member of staff, their leave request, or a
   * payroll run - is within reach.
   *
   * The row is walked back to its campus and the campus asked about. An id
   * that names nothing here, at another school or nowhere, is out of reach,
   * so the guard's answer for it is the one it gives another campus.
   */
  async canReachStaff(
    tenantId: string,
    userId: string,
    kind: StaffRowKind,
    id: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<boolean> {
    const campus = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(STAFF_ROW_CAMPUS[kind], [id]);
      return rows[0]?.branch_id ?? null;
    });
    if (!campus) return false;
    return staffWithin(await this.staffScope(tenantId, userId, access), campus);
  }

  /**
   * Whether a row reached by its campus - an admission application, or the
   * campus or class a new one names - is at a campus somebody works at.
   *
   * branchReach, not the student or staff rule: it is the question the
   * admissions pipeline and list already ask, so a registrar can open, move
   * and file exactly the applications they can find. An id that names
   * nothing here is out of reach, so the guard's answer for it is the one it
   * gives another campus.
   */
  async canReachCampusRow(
    tenantId: string,
    userId: string,
    kind: CampusRowKind,
    id: string,
    access: GrantAccess | undefined = routeAccess(),
  ): Promise<boolean> {
    const campus = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(CAMPUS_ROW_CAMPUS[kind], [id]);
      return rows[0]?.branch_id ?? null;
    });
    if (!campus) return false;
    const reach = await this.branchReach(tenantId, userId, access);
    return reach.everyone || reach.branchIds.includes(campus);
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
    access: GrantAccess | undefined = routeAccess(),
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

    return placementWithin(await this.studentScope(tenantId, userId, access), resolved);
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
    if (scope.ownRecord) {
      params.push(userId);
      clauses.push(`${alias}.user_id = $${params.length}`);
    }

    // Nobody in scope. FALSE rather than an empty WHERE, which would be TRUE
    // and hand over the school.
    if (!clauses.length) return { sql: 'FALSE', params: [] };

    return { sql: `(${clauses.join(' OR ')})`, params };
  }
}
