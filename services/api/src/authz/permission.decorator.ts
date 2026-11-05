import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AuditEvent } from '../database/audit';
import type { Level } from './permission.service';

export const PERMISSION = 'authz:permission';

/**
 * Why the guard turned a call away.
 *
 * `reach` is one answer for three situations on purpose: a student outside this
 * person's sections, a student at another school, and an id that names nobody
 * all fail the same check, and nothing that hears about a refusal - the
 * caller or the audit trail - is told which of the three it was.
 */
export type RefusalReason = 'branch' | 'permission' | 'reach';

/**
 * What a refusal on one route writes to the audit trail.
 *
 * Built from the request as it arrived - before any pipe has validated it -
 * and from the reason alone. It is handed nothing the guard looked up, so it
 * has nothing to leak: in particular not whether, or where, the student exists.
 */
export type RefusalAudit = (request: Request, reason: RefusalReason) => AuditEvent;

/**
 * What a row id names, which decides how the guard asks whether it is in reach.
 *
 * `student` is the roster's rule: the school, a campus, a section, or one's
 * own child. A `certificate` is a statement about a student and is reached
 * exactly when its student is - its id is walked back to the student, and one
 * that names no certificate is out of reach like any other. A `mandate` (a
 * family's UPI AutoPay authorisation for one child) and a `debit` taken under
 * one are reached the same way, walked back to the mandate's student. So is an
 * `invoice`: a bill is one child's, and it is reached exactly when that child
 * is - a guardian pays their own child's and nobody else's (S2-PAY-08). The
 * next three are the staff rule, and they differ only in how the id is walked
 * back to a campus - a member of staff is on one, a leave request belongs to a
 * member of staff, and a payroll run pays one. See ScopeService.staffScope for
 * why a campus is all a staff record is reached by.
 *
 * The last three are the campus rule, the one the admissions pipeline and
 * list apply: somebody reaches a row at a campus they work at, whatever their
 * grant there narrows to. An `application` is at its campus; a `branch` is
 * the campus itself, and a `class` is at its own - which is how an office's
 * new application is asked about before it exists. An `exam` and an
 * `exam_paper` are at the campus of the exam's class (S3-API-02); who may
 * enter a paper's marks or sign it off is narrower than that, and is the
 * exams service's question - see ExamReach.
 *
 * The timetable's rows follow the campus rule too: a `section` a lesson is
 * written into, a `period` of a bell schedule, a `timetable_entry`, a
 * `substitution` and a `timetable_proposal` are each at one campus.
 * A `payment` is reached as the child it is about - the invoice's or the
 * mandate's - or, for one that pays a course order, by the person who placed
 * the order; and by a grant that names no scope across the school or the
 * payment's own campus, which is how the office reads a payment that is about
 * no child at all (S2-PAY-10). See ScopeService.canReachPayment.
 */
export type RowKind =
  | 'student'
  | 'certificate'
  | 'mandate'
  | 'debit'
  | 'invoice'
  | 'payment'
  | 'staff'
  | 'leave_request'
  | 'payroll_run'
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

/** One row a call acts on, and where in the request its id is. */
export interface RowCheck {
  readonly kind: RowKind;
  readonly from: 'params' | 'query' | 'body';
  readonly key: string;
  /**
   * What the value at `key` is, when it is not the row's own id.
   *
   * `payroll_workflow` is the id of the monthly payroll workflow -
   * `payroll:<tenant>:<campus>:<YYYY-MM>` - which names the payroll run for
   * that campus and month. The guard walks it to the run and asks about the
   * run, so the workflow's state is reached exactly as the run is. One that
   * names no run - another school's, a run not yet drafted, a string that is
   * not a workflow id at all - is out of reach like any other.
   */
  readonly via?: 'payroll_workflow';
}

export interface PermissionRequirement {
  /** A module key from authz/default-matrix.json. */
  readonly module: string;
  /** R, W or A. N is the absence of a requirement, which is what @Public means. */
  readonly level: Level;
  /**
   * Where in the request to find the branch this call acts on, if it acts on
   * one. The guard then checks it against the branches the token claims.
   *
   * Omitted means the call is not branch-specific - a school-wide setting, a
   * cross-branch report.
   */
  readonly branchFrom?: 'params' | 'query' | 'body';
  /** The property name to read, when branchFrom is set. */
  readonly branchKey?: string;

  /**
   * The row this call acts on, when it acts on one.
   *
   * Declaring it means the guard checks reach as well as permission - a class
   * teacher may write attendance, and this says whose. Omitted for calls that
   * are not about a particular student: a roster, a school-wide report.
   *
   *     @RequirePermission({ module: 'attendance', level: 'W',
   *                          row: { kind: 'student', from: 'params', key: 'studentId' } })
   *
   * `kind` says what the id names: a `certificate` id is not a student's,
   * but the certificate is about one, and is reached when its student is.
   *
   * A call that acts on two rows declares both, and both must be in reach:
   * putting somebody on a payroll run is about the run and about the person.
   */
  readonly row?: RowCheck | readonly RowCheck[];

  /**
   * The level must be held through a grant that names no scope.
   *
   * For a route about no one child - the school's settlements, its linked
   * account, a pass that sends every family's pre-debit notice - there is no
   * row for the guard to ask about, and a grant narrowed to particular
   * children cannot be narrowed to an answer that is about all of them. So
   * the cell has to come from a grant whose `scope` is null: the whole school,
   * or a whole campus. A parent's grant is narrowed to their own children, so
   * R on invoicing_payments - which reads their own child's bills - does not
   * read the school's payouts (S2-PAY-10). A class teacher's grant, narrowed
   * to their own sections, is refused in the same way should a school give it
   * the cell.
   *
   * It asks which grant carries the level, not whose role it is: a school
   * that gives a role R on invoicing_payments with no scope gets the school's
   * money, and one that narrows the same role gets its own children's.
   */
  readonly unscoped?: boolean;

  /**
   * Where this call puts a student, when it puts one somewhere: admitting a
   * child into a section, or moving one to another.
   *
   * `row` asks whether the student who is there is within reach; this asks
   * whether the place they are going is. A class teacher who may write
   * records may admit a child into their own section, not into the next
   * room, and may not move one of theirs out into it either - so a move
   * declares both.
   *
   * A section in the request is asked about as a section. Only when there
   * is none is the campus asked about, and then it has to be reached whole:
   * a student with no section is outside every section-scoped grant,
   * including the one that admitted them. Neither key present means the
   * call places nobody - an amendment that leaves the section alone.
   *
   *     @RequirePermission({ module: 'student_records', level: 'W',
   *                          placement: { from: 'body', sectionKey: 'sectionId',
   *                                       branchKey: 'branchId' } })
   */
  readonly placement?: {
    readonly from: 'params' | 'query' | 'body';
    readonly sectionKey: string;
    readonly branchKey?: string;
  };

  /**
   * Record a refusal of this route in the audit trail, as this describes it.
   *
   * Opt-in, per route, and for the routes whose service records its own
   * refusals in the same words - the register's batch writes
   * `attendance.refused` when it turns somebody away, so the remark routes,
   * refused here instead, say so too. Not every guarded route: most refusals
   * are a screen asking before it hides a button, and a trail full of those
   * hides the attempts worth reading.
   *
   * Written in a transaction of its own, under the caller's tenant, because
   * there is no other transaction - nothing was written. If that write fails
   * the refusal still stands; the failure is logged.
   */
  readonly auditRefusal?: RefusalAudit;
}

/**
 * Declares what a route needs. Read by PermissionGuard.
 *
 * Deliberately a declaration rather than a call inside the handler: a
 * permission check written in the body of a method is invisible from the route
 * table, and the one that is missing looks exactly like the ones that are there.
 */
export const RequirePermission = (requirement: PermissionRequirement): MethodDecorator =>
  SetMetadata(PERMISSION, requirement);
