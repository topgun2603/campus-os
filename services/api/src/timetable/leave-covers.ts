import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { IN_SESSION } from './my-day.service';

export interface LeaveCovers {
  raised: number;
  withdrawn: number;
  /** Covers somebody was already assigned to: left standing, for a person to unwind. */
  assignedLeft: number;
}

/**
 * The lessons a teacher's approved leave leaves uncovered (S3-API-08).
 *
 * One unassigned substitution for every lesson the teacher has on a day of the
 * leave, inside the caller's transaction so the approval and its covers are
 * one fact. Nobody is assigned here: "AI proposes; you confirm" is a schema
 * constraint on `substitution`, and choosing the person stays a person's call.
 *
 * A day the campus is shut raises nothing, on either of the two ways a school
 * says so: a weekday it never opens (campus_off_days, S3-API-46) and a dated
 * holiday or closure on its calendar (school_closed). Only the year in session
 * at the lesson's campus counts, as the teacher's own day does.
 *
 * Replay-safe twice over. The caller only reaches this on a real transition to
 * approved, and the insert is ON CONFLICT DO NOTHING against the one-open-cover-
 * per-lesson index, so a lesson already covered - raised by hand, or by an
 * earlier approval of an overlapping request - is never raised twice. A
 * half-day is the whole day's lessons: the leave records a day count, not which
 * half, and an unneeded cover is one click to cancel where a missing one is a
 * class without a teacher.
 */
export async function raiseLeaveCovers(
  client: PoolClient,
  audit: AuditRecorder,
  leaveRequestId: string,
): Promise<number> {
  const { rows } = await client.query<{ id: string; branch_id: string; on_date: string }>(
    `WITH leave AS (
       SELECT id, staff_id, starts_on, ends_on FROM leave_request WHERE id = $1
     ),
     days AS (
       SELECT g::date AS on_date, EXTRACT(ISODOW FROM g)::int AS dow
         FROM leave, generate_series(leave.starts_on, leave.ends_on, interval '1 day') AS g
     ),
     ${IN_SESSION}
     INSERT INTO substitution
       (tenant_id, branch_id, timetable_entry_id, section_id, period_id, on_date, day_of_week,
        absent_staff_id, leave_request_id, note)
     SELECT app_current_tenant_id(), e.branch_id, e.id, e.section_id, e.period_id, d.on_date,
            e.day_of_week, e.teacher_staff_id, leave.id, 'Raised by approved leave'
       FROM leave
       JOIN timetable_entry e ON e.teacher_staff_id = leave.staff_id
       JOIN days d ON d.dow = e.day_of_week
       JOIN section sec ON sec.id = e.section_id
       JOIN class c ON c.id = sec.class_id
       JOIN in_session y ON y.branch_id = e.branch_id AND y.academic_year = c.academic_year
      WHERE NOT (d.dow = ANY (campus_off_days(e.branch_id)))
        AND NOT EXISTS (
          SELECT 1 FROM school_calendar_entry k
           WHERE k.branch_id = e.branch_id AND k.school_closed
             AND d.on_date BETWEEN k.starts_on AND k.ends_on)
     ON CONFLICT (tenant_id, section_id, on_date, period_id) WHERE status <> 'cancelled'
     DO NOTHING
     RETURNING id, branch_id, to_char(on_date, 'YYYY-MM-DD') AS on_date`,
    [leaveRequestId],
  );
  for (const row of rows) {
    audit({
      action: 'substitution.raised',
      entityType: 'substitution',
      entityId: row.id,
      branchId: row.branch_id,
      summary: `Raised by approved leave for ${row.on_date}`,
      after: { leaveRequestId, onDate: row.on_date, status: 'unassigned' },
    });
  }
  return rows.length;
}

/**
 * Takes back the covers a leave raised that nobody has been assigned to.
 *
 * Cancelled, never deleted: the row saying it was cancelled is what tells
 * "nobody arranged anything" from "it was arranged and undone". A cover with a
 * person assigned is left alone - they were told to be somewhere, and telling
 * them otherwise is a human's act - and counted, so the caller can say so.
 */
export async function withdrawLeaveCovers(
  client: PoolClient,
  audit: AuditRecorder,
  leaveRequestId: string,
): Promise<{ withdrawn: number; assignedLeft: number }> {
  const { rows } = await client.query<{ id: string; branch_id: string; on_date: string }>(
    `UPDATE substitution
        SET status = 'cancelled', note = 'Leave no longer approved'
      WHERE leave_request_id = $1 AND status = 'unassigned'
      RETURNING id, branch_id, to_char(on_date, 'YYYY-MM-DD') AS on_date`,
    [leaveRequestId],
  );
  for (const row of rows) {
    audit({
      action: 'substitution.cancelled',
      entityType: 'substitution',
      entityId: row.id,
      branchId: row.branch_id,
      summary: `Withdrawn: the leave for ${row.on_date} is no longer approved`,
      before: { status: 'unassigned' },
      after: { status: 'cancelled', leaveRequestId },
    });
  }
  const left = await client.query<{ n: string }>(
    `SELECT count(*) AS n FROM substitution WHERE leave_request_id = $1 AND status = 'assigned'`,
    [leaveRequestId],
  );
  return { withdrawn: rows.length, assignedLeft: Number(left.rows[0]?.n ?? 0) };
}
