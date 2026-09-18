import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type {
  AttendanceBatchResult,
  AttendanceMarkResult,
  MarkedStudent,
  SubmitAttendanceBatch,
} from './attendance.dto';

interface ResultRow {
  student_id: string;
  period_id: string | null;
  branch_id: string;
  /** The upsert wrote this row. False when a lower-ranked source lost. */
  applied: boolean;
  inserted: boolean;
  changed: boolean;
}

/**
 * The register, arriving from a phone that may have been offline when it was
 * marked.
 *
 * Three things this has to get right, and they are the three the schema was
 * built for:
 *
 * **A replay is not a correction.** The device retries because it never saw our
 * reply, so the same roster arrives four times. One student, one day, one
 * period is one row - the unique index sees to that - but the audit trail must
 * not claim forty corrections when nothing changed, and the device must be told
 * which of its marks were new so it can clear its queue honestly.
 *
 * **A batch is one act.** A teacher pressed submit once. That is one audit
 * event with the counts on it, not forty. What does get its own event is a mark
 * that *changed* - the disputable thing, the one a parent asks about.
 *
 * **Reach is checked for every student, in the query.** A batch is not one row,
 * so the guard's row check cannot do it. Filtering in JavaScript after the write
 * would be too late, and filtering before it would be a second round trip that
 * another request can invalidate.
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * The register as it stands, for one day.
   *
   * This did not exist, and its absence was not obvious from the console: the
   * screen loads a roster, marks everybody present by default, and had no way
   * to ask what was actually recorded. So a teacher who marked three children
   * absent on Monday, then opened the register again, was shown forty children
   * present - and submitting would have overwritten the real marks with the
   * default. A register you can write and cannot read is worse than one you
   * cannot write.
   *
   * Narrowed by the same scope as everything else: a class teacher gets their
   * own sections, and a student outside their reach is simply not here.
   */
  async forDay(
    tenantId: string,
    userId: string,
    date: string,
    sectionId?: string,
  ): Promise<{ date: string; marks: MarkedStudent[] }> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params, date];
    const datePlace = `$${params.length}`;
    let section = '';
    if (sectionId) {
      params.push(sectionId);
      section = ` AND s.section_id = $${params.length}`;
    }

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{
        student_id: string;
        state: string;
        note: string | null;
        source: string;
      }>(
        `SELECT m.student_id, m.state, m.note, m.source
           FROM attendance_mark m
           JOIN student s ON s.id = m.student_id
          WHERE m.attendance_date = ${datePlace}
            AND ${filter.sql}${section}`,
        params,
      );
      return result.rows;
    });

    return {
      date,
      marks: rows.map((r) => ({
        studentId: r.student_id,
        state: r.state,
        note: r.note,
        source: r.source,
      })),
    };
  }

  async submit(
    tenantId: string,
    userId: string,
    body: SubmitAttendanceBatch,
  ): Promise<AttendanceBatchResult> {
    const source = body.source ?? 'teacher';

    // Postgres refuses to let ON CONFLICT DO UPDATE touch the same row twice in
    // one statement, and it says so in a way nobody could act on. A batch that
    // marks a child twice is ambiguous anyway: it is a client bug, and the
    // client should be told which child rather than shown a database error.
    const seen = new Set<string>();
    for (const mark of body.marks) {
      const key = `${mark.studentId}:${mark.periodId ?? ''}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          `Student ${mark.studentId} appears twice in this batch for the same period. ` +
            'Send one mark per student; the last one the teacher chose is the one to send.',
        );
      }
      seen.add(key);
    }

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    // The scope's own placeholders come first, exactly as the student list does
    // it, so the numbering it generated stays correct.
    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const tenant = p(tenantId);
    const date = p(body.date);
    const src = p(source);
    // A teacher-sourced mark must name the teacher; a machine one must not
    // claim to be a person. The database refuses the first, and this decides
    // the second rather than letting a caller assert it.
    const marker = p(source === 'teacher' ? userId : null);
    const studentIds = p(body.marks.map((m) => m.studentId));
    const periodIds = p(body.marks.map((m) => m.periodId ?? null));
    const states = p(body.marks.map((m) => m.state));
    const clientTimes = p(body.marks.map((m) => m.clientTs));
    const keys = p(body.marks.map((m) => m.idempotencyKey));
    /*
     * Absent stays absent, empty clears.
     *
     * `undefined` becomes NULL, which the upsert's coalesce reads as "leave
     * the note alone" - so correcting a state does not wipe the reason. An
     * empty string is a real value and overwrites, which is how a teacher
     * deletes a remark they typed by mistake.
     */
    const notes = p(body.marks.map((m) => m.note ?? null));

    /*
     * One statement, and the shape of it is the point.
     *
     * The final SELECT is driven by `allowed`, not by `upserted`. That
     * distinction is what separates "this child is not in your classes" from
     * "your mark did not overrule the one on file" - two very different
     * answers that both produce fewer written rows than marks submitted.
     * Driving off the written rows would have turned an ordinary bus sync,
     * where the teacher has already marked the class, into a 403.
     */
    const sql = `
      WITH incoming AS (
        SELECT * FROM unnest(
          ${studentIds}::uuid[], ${periodIds}::uuid[], ${states}::text[],
          ${clientTimes}::timestamptz[], ${keys}::text[], ${notes}::text[]
        ) AS t(student_id, period_id, state, client_ts, idempotency_key, note)
      ),
      -- Reach, in the query. A student this person does not reach is simply
      -- not here, and the row count is what tells the caller so.
      allowed AS (
        SELECT i.*, s.branch_id
          FROM incoming i
          JOIN student s ON s.id = i.student_id
         WHERE ${filter.sql}
      ),
      -- The mark before this statement, from the same snapshot. It answers
      -- both questions the caller has: whether this was a creation, and
      -- whether anything actually changed. A second read after the write would
      -- answer neither, because it would see our own row.
      prior AS (
        SELECT m.student_id, m.period_id, m.state
          FROM attendance_mark m
          JOIN incoming i
            ON i.student_id = m.student_id
           AND i.period_id IS NOT DISTINCT FROM m.period_id
         WHERE m.tenant_id = ${tenant} AND m.attendance_date = ${date}
      ),
      upserted AS (
        INSERT INTO attendance_mark
          (tenant_id, branch_id, student_id, attendance_date, period_id,
           state, source, marked_by_user_id, client_ts, idempotency_key, note)
        SELECT ${tenant}, a.branch_id, a.student_id, ${date}, a.period_id,
               a.state, ${src}, ${marker}, a.client_ts, a.idempotency_key, a.note
          FROM allowed a
        ON CONFLICT (tenant_id, student_id, attendance_date, period_id) DO UPDATE
          SET state = excluded.state,
              source = excluded.source,
              marked_by_user_id = excluded.marked_by_user_id,
              client_ts = excluded.client_ts,
              synced_at = now(),
              idempotency_key = excluded.idempotency_key,
              -- coalesce, not assignment: a submission that carries no note
              -- is correcting the state, and silently wiping the reason
              -- somebody typed beside it would be the worse of the two
              -- surprises. An empty string is how a note is cleared.
              note = coalesce(excluded.note, attendance_mark.note)
          -- The clause the schema's trigger hints at. Without it a bus feed
          -- syncing after a teacher raises, which is right for a mistake and
          -- wrong for a normal Tuesday.
          WHERE attendance_source_rank(excluded.source)
                >= attendance_source_rank(attendance_mark.source)
        RETURNING student_id, period_id, state
      )
      SELECT a.student_id,
             a.period_id,
             a.branch_id,
             (u.student_id IS NOT NULL) AS applied,
             -- Whether there was a mark before this statement, not the xmax
             -- trick: system columns cannot be retrieved from a partitioned
             -- table, and the prior mark answers the question more directly.
             (pr.student_id IS NULL) AS inserted,
             coalesce(pr.student_id IS NULL OR pr.state IS DISTINCT FROM u.state, false) AS changed
        FROM allowed a
        LEFT JOIN upserted u
          ON u.student_id = a.student_id
         AND u.period_id IS NOT DISTINCT FROM a.period_id
        LEFT JOIN prior pr
          ON pr.student_id = a.student_id
         AND pr.period_id IS NOT DISTINCT FROM a.period_id`;

    let written: { outcomes: AttendanceMarkResult[]; counts: Counts };
    try {
      written = await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<ResultRow>(sql, params);

        // Every mark reaches its student, or the batch is refused whole - and
        // refused from inside the transaction, so nothing is left half
        // applied. Accepting part of a register would leave a teacher unable
        // to tell which children were marked, and would hide an attempt to
        // mark somebody else's class behind a 200.
        if (rows.length < body.marks.length) {
          const reached = new Set(rows.map((row) => row.student_id));
          throw new OutOfReach(
            body.marks.map((m) => m.studentId).filter((id) => !reached.has(id)),
          );
        }

        const outcomes = this.outcomes(body, rows);
        const counts = this.count(outcomes);

        // A mark that changed is the disputable act, so it gets its own record
        // against the student a parent will ask about.
        for (const row of rows.filter((r) => r.changed && !r.inserted)) {
          audit({
            action: 'attendance.corrected',
            entityType: 'student',
            entityId: row.student_id,
            branchId: row.branch_id,
            summary: `Attendance for ${body.date} changed to ${this.stateOf(body, row)} by ${source}`,
          });
        }

        // The batch itself, always. A replay that changed nothing still
        // records that a device synced - which is the evidence that a school's
        // phones are reaching us at all, and the thing whose absence is worth
        // noticing.
        audit({
          action: 'attendance.recorded',
          entityType: 'attendance_batch',
          branchId: rows[0]?.branch_id,
          summary:
            `${body.marks.length} marks for ${body.date} from ${source}: ` +
            `${counts.created} new, ${counts.updated} changed, ${counts.unchanged} replayed, ` +
            `${counts.refused} not applied`,
          after: { date: body.date, source, ...counts },
        });

        return { outcomes, counts };
      });
    } catch (error) {
      if (!(error instanceof OutOfReach)) throw error;

      // Recorded in a transaction of its own, because the one that would have
      // carried it has just been rolled back. A refusal nobody recorded is a
      // permission problem nobody hears about - and it is also how a school
      // finds out somebody is trying doors.
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'attendance.refused',
          entityType: 'attendance_batch',
          summary:
            `${error.studentIds.length} of ${body.marks.length} students for ${body.date} ` +
            'are outside this person’s classes; nothing was written',
          after: { date: body.date, source, studentIds: error.studentIds },
        });
        return Promise.resolve();
      });

      throw new ForbiddenException(
        `${error.studentIds.length} of ${body.marks.length} students are not in your classes: ` +
          `${error.studentIds.slice(0, 5).join(', ')}${error.studentIds.length > 5 ? '…' : ''}. ` +
          'Nothing was recorded.',
      );
    }

    return { date: body.date, ...written.counts, results: written.outcomes };
  }

  /** One result per submitted mark, in the order submitted. */
  private outcomes(body: SubmitAttendanceBatch, rows: readonly ResultRow[]): AttendanceMarkResult[] {
    const byKey = new Map(rows.map((row) => [`${row.student_id}:${row.period_id ?? ''}`, row]));

    return body.marks.map((mark) => {
      const row = byKey.get(`${mark.studentId}:${mark.periodId ?? ''}`);
      let outcome: AttendanceMarkResult['outcome'];
      if (!row || !row.applied) {
        // The mark on file outranks this one. Normal for a bus feed arriving
        // after the teacher, and not an error: the device is told so it can
        // stop resending, and the mark it wanted is readable.
        outcome = 'refused';
      } else if (row.inserted) {
        outcome = 'created';
      } else {
        outcome = row.changed ? 'updated' : 'unchanged';
      }

      return { studentId: mark.studentId, periodId: mark.periodId ?? null, outcome };
    });
  }

  private count(results: readonly AttendanceMarkResult[]): Counts {
    return {
      created: results.filter((r) => r.outcome === 'created').length,
      updated: results.filter((r) => r.outcome === 'updated').length,
      unchanged: results.filter((r) => r.outcome === 'unchanged').length,
      refused: results.filter((r) => r.outcome === 'refused').length,
    };
  }

  private stateOf(body: SubmitAttendanceBatch, row: ResultRow): string {
    const mark = body.marks.find(
      (m) => m.studentId === row.student_id && (m.periodId ?? null) === row.period_id,
    );
    return mark?.state ?? 'unknown';
  }
}

interface Counts {
  created: number;
  updated: number;
  unchanged: number;
  refused: number;
}

/**
 * A batch naming students this person does not reach.
 *
 * Thrown inside the transaction so the write is rolled back with it, and
 * caught outside so the attempt can still be recorded. Deliberately not an
 * HttpException: throwing one here would be answering the request from inside
 * a transaction that has not finished failing.
 */
class OutOfReach extends Error {
  constructor(readonly studentIds: readonly string[]) {
    super(`${studentIds.length} students out of reach`);
    this.name = 'OutOfReach';
  }
}
