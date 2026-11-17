import { ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type {
  AssignSubstitute,
  CancelSubstitution,
  RaiseSubstitution,
  SubjectFit,
  Substitution,
  SubstituteCandidate,
  SubstituteRanking,
  SubstitutionQuery,
  SubstitutionStatus,
} from './timetable.dto';
import { guarded, one } from './timetable.errors';

interface SubstitutionRow {
  id: string;
  branch_id: string;
  timetable_entry_id: string | null;
  section_id: string;
  section_label: string;
  period_id: string;
  period_name: string;
  starts_at: string;
  on_date: string;
  day_of_week: number;
  academic_year: string;
  subject_id: string | null;
  subject_name: string | null;
  room: string | null;
  absent_staff_id: string;
  absent_name: string;
  substitute_staff_id: string | null;
  substitute_name: string | null;
  status: SubstitutionStatus;
  confirmed_by_label: string | null;
  confirmed_at: Date | null;
  note: string | null;
}

const SUBSTITUTION_SELECT = `
  SELECT s.id, s.branch_id, s.timetable_entry_id, s.section_id,
         c.name || '-' || sec.name AS section_label,
         s.period_id, p.name AS period_name, to_char(p.starts_at, 'HH24:MI') AS starts_at,
         to_char(s.on_date, 'YYYY-MM-DD') AS on_date, s.day_of_week, p.academic_year,
         e.subject_id, sub.name AS subject_name, e.room,
         s.absent_staff_id, a.full_name AS absent_name,
         s.substitute_staff_id, b.full_name AS substitute_name,
         s.status, s.confirmed_by_label, s.confirmed_at, s.note
    FROM substitution s
    JOIN section sec ON sec.id = s.section_id
    JOIN class c ON c.id = sec.class_id
    JOIN period p ON p.id = s.period_id
    JOIN staff a ON a.id = s.absent_staff_id
    LEFT JOIN staff b ON b.id = s.substitute_staff_id
    LEFT JOIN timetable_entry e ON e.id = s.timetable_entry_id
    LEFT JOIN subject sub ON sub.id = e.subject_id`;

const toSubstitution = (row: SubstitutionRow): Substitution => ({
  id: row.id,
  branchId: row.branch_id,
  timetableEntryId: row.timetable_entry_id,
  sectionId: row.section_id,
  sectionLabel: row.section_label,
  periodId: row.period_id,
  periodName: row.period_name,
  startsAt: row.starts_at,
  onDate: row.on_date,
  subjectName: row.subject_name,
  room: row.room,
  absentStaffId: row.absent_staff_id,
  absentName: row.absent_name,
  substituteStaffId: row.substitute_staff_id,
  substituteName: row.substitute_name,
  status: row.status,
  confirmedBy: row.confirmed_by_label,
  confirmedAt: row.confirmed_at ? row.confirmed_at.toISOString() : null,
  note: row.note,
});

const FIT_RANK: Record<SubjectFit, number> = { subject: 0, section: 1, none: 2 };

/**
 * Covers for a teacher who is away, and who could take them.
 *
 * "Ranked by subject fit and current load. AI proposes; you confirm." The
 * ranking is a read - it writes nothing and assigns nobody - and the
 * assignment is a separate call made by a person, whose name the schema
 * requires on the row before it may say 'assigned'. Ranking is deterministic
 * arithmetic over the grid rather than a model's opinion, which is what lets
 * each candidate carry the reason it is where it is.
 */
@Injectable()
export class SubstitutionsService {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string, query: SubstitutionQuery): Promise<Substitution[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SubstitutionRow>(
        `${SUBSTITUTION_SELECT}
          WHERE s.branch_id = $1 AND s.on_date = $2::date
          ORDER BY p.starts_at, section_label`,
        [query.branchId, query.onDate],
      );
      return rows.map(toSubstitution);
    });
  }

  async raise(body: RaiseSubstitution): Promise<Substitution> {
    return this.db.mutate(async (client, audit) => {
      const entry = await one<{
        branch_id: string;
        section_id: string;
        period_id: string;
        day_of_week: number;
        teacher_staff_id: string | null;
        teacher_name: string | null;
        weekday_of_date: number;
      }>(
        client,
        `SELECT e.branch_id, e.section_id, e.period_id, e.day_of_week, e.teacher_staff_id,
                st.full_name AS teacher_name,
                EXTRACT(ISODOW FROM $2::date)::int AS weekday_of_date
           FROM timetable_entry e LEFT JOIN staff st ON st.id = e.teacher_staff_id
          WHERE e.id = $1`,
        [body.timetableEntryId, body.onDate],
        'No such period on the timetable.',
      );

      if (!entry.teacher_staff_id) {
        throw new ConflictException(
          'Nobody teaches that period, so there is nobody to cover for. Assign it a teacher instead.',
        );
      }
      // The schema would refuse this too, as a foreign key failure. A cover
      // dated for a day the lesson is not taught is the bug that sends a
      // teacher to an empty room, and deserves a sentence.
      if (entry.weekday_of_date !== entry.day_of_week) {
        throw new ConflictException(
          `${body.onDate} is a ${WEEKDAYS[entry.weekday_of_date]}; that period is on ${WEEKDAYS[entry.day_of_week]}s.`,
        );
      }

      if (body.leaveRequestId) {
        const { rows } = await client.query<{ covers: boolean }>(
          `SELECT $3::date BETWEEN starts_on AND ends_on AS covers
             FROM leave_request WHERE id = $1 AND staff_id = $2`,
          [body.leaveRequestId, entry.teacher_staff_id, body.onDate],
        );
        if (!rows[0]?.covers) {
          throw new ConflictException(
            `That leave request is not ${entry.teacher_name ?? 'the teacher'}’s leave on ${body.onDate}.`,
          );
        }
      }

      const { rows } = await guarded(() =>
        client.query<{ id: string }>(
          `INSERT INTO substitution
             (tenant_id, branch_id, timetable_entry_id, section_id, period_id, on_date, day_of_week,
              absent_staff_id, leave_request_id, note)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5::date, $6, $7, $8, $9)
           RETURNING id`,
          [
            entry.branch_id,
            body.timetableEntryId,
            entry.section_id,
            entry.period_id,
            body.onDate,
            entry.day_of_week,
            entry.teacher_staff_id,
            body.leaveRequestId ?? null,
            body.note?.trim() || null,
          ],
        ),
      );
      const raised = await byId(client, (rows[0] as { id: string }).id);
      audit({
        action: 'substitution.raised',
        entityType: 'substitution',
        entityId: raised.id,
        branchId: raised.branchId,
        after: raised,
      });
      return raised;
    });
  }

  async assign(id: string, body: AssignSubstitute): Promise<Substitution> {
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const before = await lockedRow(client, id);
      if (before.status === 'cancelled') {
        throw new ConflictException('That cover was cancelled. Raise a new one if it is needed again.');
      }
      if (body.substituteStaffId === before.absent_staff_id) {
        throw new ConflictException('A teacher cannot cover their own class.');
      }

      const person = await one<{ full_name: string; status: string }>(
        client,
        'SELECT full_name, status FROM staff WHERE id = $1',
        [body.substituteStaffId],
        'No such member of staff.',
      );
      if (person.status !== 'active') {
        throw new ConflictException(`${person.full_name} is not working at the moment.`);
      }

      const busy = await busyReason(client, body.substituteStaffId, before);
      if (busy) throw new ConflictException(`${person.full_name} ${busy}.`);

      // The confirmer is the person making this call, in words, because the
      // record has to outlive their account. There is no other way for a
      // substitution to reach 'assigned'.
      const label = context?.actorLabel ?? context?.userId ?? 'Unknown';
      await guarded(() =>
        client.query(
          `UPDATE substitution
              SET substitute_staff_id = $2, status = 'assigned',
                  confirmed_by_user_id = $3, confirmed_by_label = $4, confirmed_at = now(),
                  note = coalesce($5, note)
            WHERE id = $1`,
          [id, body.substituteStaffId, context?.userId ?? null, label, body.note?.trim() || null],
        ),
      );
      const after = await byId(client, id);
      audit({
        action: 'substitution.assigned',
        entityType: 'substitution',
        entityId: id,
        branchId: before.branch_id,
        summary: `${person.full_name} covers ${before.section_label}, ${before.period_name} on ${before.on_date}`,
        before: toSubstitution(before),
        after,
      });
      return after;
    });
  }

  /**
   * Cancels a cover. Never deleted: the row saying it was cancelled is what
   * tells "nobody arranged anything" apart from "it was arranged and undone".
   */
  async cancel(id: string, body: CancelSubstitution): Promise<Substitution> {
    return this.db.mutate(async (client, audit) => {
      const before = await lockedRow(client, id);
      if (before.status === 'cancelled') throw new ConflictException('That cover is already cancelled.');
      await client.query(
        `UPDATE substitution
            SET status = 'cancelled', substitute_staff_id = NULL,
                confirmed_by_user_id = NULL, confirmed_by_label = NULL, confirmed_at = NULL,
                note = coalesce($2, note)
          WHERE id = $1`,
        [id, body.note?.trim() || null],
      );
      const after = await byId(client, id);
      audit({
        action: 'substitution.cancelled',
        entityType: 'substitution',
        entityId: id,
        branchId: before.branch_id,
        before: toSubstitution(before),
        after,
      });
      return after;
    });
  }

  /**
   * Everybody free to take this cover, best first.
   *
   * Free means: active, not the teacher who is away, not on approved leave
   * that day, not teaching a lesson of their own at an overlapping time that
   * weekday, and not already covering one then. Best means subject fit first
   * ("Ms. Nair · Science · best fit"), then how many of the same teacher's
   * other open covers that day they could also take ("free both periods"),
   * then the lightest load, then their own campus before another.
   */
  async rank(tenantId: string, id: string): Promise<SubstituteRanking> {
    return this.db.withTenant(tenantId, async (client) => {
      const target = await one<SubstitutionRow>(
        client,
        `${SUBSTITUTION_SELECT} WHERE s.id = $1`,
        [id],
        'No such substitution.',
      );

      const { rows: people } = await client.query<{
        id: string;
        full_name: string;
        designation: string | null;
        branch_id: string;
        teaches_subject: boolean;
        teaches_section: boolean;
        weekly: string;
        covers: string;
      }>(
        `SELECT st.id, st.full_name, st.designation, st.branch_id,
                ($3::uuid IS NOT NULL AND EXISTS (
                  SELECT 1 FROM timetable_entry e
                   WHERE e.teacher_staff_id = st.id AND e.subject_id = $3)) AS teaches_subject,
                EXISTS (SELECT 1 FROM timetable_entry e
                         WHERE e.teacher_staff_id = st.id AND e.section_id = $4) AS teaches_section,
                (SELECT count(*) FROM timetable_entry e JOIN period p ON p.id = e.period_id
                  WHERE e.teacher_staff_id = st.id AND p.academic_year = $5) AS weekly,
                (SELECT count(*) FROM substitution x
                  WHERE x.substitute_staff_id = st.id AND x.status = 'assigned'
                    AND date_trunc('week', x.on_date) = date_trunc('week', $2::date)) AS covers
           FROM staff st
          WHERE st.status = 'active'
            AND st.id <> $1
            AND (lower(coalesce(st.category, '')) = 'teaching'
                 OR EXISTS (SELECT 1 FROM timetable_entry e WHERE e.teacher_staff_id = st.id))
            AND NOT EXISTS (
              SELECT 1 FROM leave_request l
               WHERE l.staff_id = st.id AND l.status = 'approved'
                 AND $2::date BETWEEN l.starts_on AND l.ends_on)`,
        [target.absent_staff_id, target.on_date, target.subject_id, target.section_id, target.academic_year],
      );

      // The slots to be free for: this one, and the same teacher's other open
      // covers that day, so "free both periods" is a count rather than a guess.
      const { rows: slots } = await client.query<{ id: string; lo: number; hi: number }>(
        `SELECT s.id, lower(p.during) AS lo, upper(p.during) AS hi
           FROM substitution s JOIN period p ON p.id = s.period_id
          WHERE s.absent_staff_id = $1 AND s.on_date = $2::date
            AND (s.id = $3 OR s.status = 'unassigned')`,
        [target.absent_staff_id, target.on_date, id],
      );

      const ids = people.map((p) => p.id);
      const { rows: busy } = ids.length
        ? await client.query<{ staff_id: string; lo: number; hi: number }>(
            `SELECT e.teacher_staff_id AS staff_id, lower(p.during) AS lo, upper(p.during) AS hi
               FROM timetable_entry e JOIN period p ON p.id = e.period_id
              WHERE e.teacher_staff_id = ANY($1::uuid[]) AND e.day_of_week = $2
                AND p.academic_year = $4
             UNION ALL
             SELECT x.substitute_staff_id, lower(p.during), upper(p.during)
               FROM substitution x JOIN period p ON p.id = x.period_id
              WHERE x.substitute_staff_id = ANY($1::uuid[]) AND x.on_date = $3::date
                AND x.status = 'assigned' AND x.id <> $5`,
            [ids, target.day_of_week, target.on_date, target.academic_year, id],
          )
        : { rows: [] as { staff_id: string; lo: number; hi: number }[] };

      const busyBy = new Map<string, { lo: number; hi: number }[]>();
      for (const b of busy) {
        const list = busyBy.get(b.staff_id) ?? [];
        list.push(b);
        busyBy.set(b.staff_id, list);
      }
      const freeFor = (staffId: string, slot: { lo: number; hi: number }): boolean =>
        !(busyBy.get(staffId) ?? []).some((b) => b.lo < slot.hi && slot.lo < b.hi);

      const mine = slots.find((s) => s.id === id);
      const others = slots.filter((s) => s.id !== id);

      const candidates: SubstituteCandidate[] = people
        .filter((p) => !mine || freeFor(p.id, mine))
        .map((p) => {
          const subjectFit: SubjectFit = p.teaches_subject
            ? 'subject'
            : p.teaches_section
              ? 'section'
              : 'none';
          const alsoFreeFor = others.filter((s) => freeFor(p.id, s)).length;
          const weeklyPeriods = Number(p.weekly);
          const coversThisWeek = Number(p.covers);
          return {
            staffId: p.id,
            fullName: p.full_name,
            designation: p.designation,
            sameCampus: p.branch_id === target.branch_id,
            subjectFit,
            weeklyPeriods,
            coversThisWeek,
            alsoFreeFor,
            reason: reasonFor(subjectFit, alsoFreeFor, others.length, weeklyPeriods, coversThisWeek),
          };
        })
        .sort(
          (a, b) =>
            FIT_RANK[a.subjectFit] - FIT_RANK[b.subjectFit] ||
            b.alsoFreeFor - a.alsoFreeFor ||
            a.weeklyPeriods + a.coversThisWeek - (b.weeklyPeriods + b.coversThisWeek) ||
            Number(b.sameCampus) - Number(a.sameCampus) ||
            a.fullName.localeCompare(b.fullName),
        );

      return { substitution: toSubstitution(target), candidates };
    });
  }
}

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function reasonFor(
  fit: SubjectFit,
  alsoFreeFor: number,
  others: number,
  weekly: number,
  covers: number,
): string {
  const parts = [
    fit === 'subject' ? 'Best fit' : fit === 'section' ? 'Teaches this class' : 'Low subject fit',
  ];
  if (others > 0) {
    parts.push(
      alsoFreeFor === others
        ? others === 1
          ? 'free both periods'
          : `free all ${others + 1} periods`
        : alsoFreeFor === 0
          ? 'free this period only'
          : `free ${alsoFreeFor + 1} of ${others + 1} periods`,
    );
  }
  parts.push(`${weekly} periods a week`);
  if (covers > 0) parts.push(`${covers} ${covers === 1 ? 'cover' : 'covers'} this week`);
  return parts.join(' · ');
}

/**
 * Why somebody cannot take a cover, or null when they can.
 *
 * By time rather than by period id: a teacher who also works at another
 * campus is in a lesson whenever its minutes overlap these, whatever that
 * campus calls the period. The year still has to match - last year's grid is
 * still on record and nobody is teaching it.
 */
async function busyReason(
  client: PoolClient,
  staffId: string,
  cover: SubstitutionRow,
): Promise<string | null> {
  const { rows } = await client.query<{ why: string }>(
    `WITH slot AS (SELECT during, academic_year FROM period WHERE id = $2)
     SELECT 'is on approved leave that day' AS why
       FROM leave_request l
      WHERE l.staff_id = $1 AND l.status = 'approved' AND $3::date BETWEEN l.starts_on AND l.ends_on
     UNION ALL
     SELECT 'is teaching ' || c.name || '-' || sec.name || ' then'
       FROM timetable_entry e
       JOIN period p ON p.id = e.period_id
       JOIN section sec ON sec.id = e.section_id
       JOIN class c ON c.id = sec.class_id
      WHERE e.teacher_staff_id = $1 AND e.day_of_week = $4
        AND p.academic_year = (SELECT academic_year FROM slot)
        AND p.during && (SELECT during FROM slot)
     UNION ALL
     SELECT 'is already covering another class then'
       FROM substitution x JOIN period p ON p.id = x.period_id
      WHERE x.substitute_staff_id = $1 AND x.on_date = $3::date AND x.status = 'assigned'
        AND x.id <> $5 AND p.during && (SELECT during FROM slot)
     LIMIT 1`,
    [staffId, cover.period_id, cover.on_date, cover.day_of_week, cover.id],
  );
  return rows[0]?.why ?? null;
}

async function lockedRow(client: PoolClient, id: string): Promise<SubstitutionRow> {
  await one(client, 'SELECT id FROM substitution WHERE id = $1 FOR UPDATE', [id], 'No such substitution.');
  return one<SubstitutionRow>(client, `${SUBSTITUTION_SELECT} WHERE s.id = $1`, [id], 'No such substitution.');
}

async function byId(client: PoolClient, id: string): Promise<Substitution> {
  return toSubstitution(
    await one<SubstitutionRow>(client, `${SUBSTITUTION_SELECT} WHERE s.id = $1`, [id], 'No such substitution.'),
  );
}
