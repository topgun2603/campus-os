import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { CalendarService } from '../calendar/calendar.service';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AttendanceBatchResult,
  AttendanceMarkResult,
  AttendanceRemark,
  AttendanceRemarkPeriod,
  AttendanceRemarkTarget,
  SetAttendanceRemark,
  DayRegister,
  DayRegisterQuery,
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
  /** Which half changed, so the audit trail can say. */
  state_changed: boolean;
  note_changed: boolean;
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
    private readonly calendar: CalendarService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * The register as it stands, for one day.
   *
   * This did not exist, and its absence was not visible from the screen that
   * needed it: the console loads a roster, draws everybody present by default,
   * and had nothing to ask what was actually recorded. So a teacher who marked
   * three children absent before lunch and opened the register again after it
   * was shown forty present - and submitting would have written that over the
   * real marks. A register that can be written and not read is worse than one
   * that cannot be written.
   *
   * Only marks come back, never a roster. "Not marked" and "marked present"
   * are different facts, and collapsing them here is the thing that produced
   * the lie in the first place; the screen already knows the roll.
   *
   * Narrowed the same way every list is: to the school by row level security,
   * and to the students this person reaches by their grants and guardianships.
   * A day's register is bounded by the roll, so there is no page - the widest
   * question anybody can ask is one school, one day.
   */
  async forDay(tenantId: string, userId: string, query: DayRegisterQuery): Promise<DayRegister> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const date = p(query.date);
    // Omitted means every student in reach, which is what the console asks for
    // when no section is chosen. A section outside this person's reach narrows
    // to nothing rather than widening anything: the filter still applies.
    const section = query.sectionId ? ` AND s.section_id = ${p(query.sectionId)}` : '';

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{
        student_id: string;
        period_id: string | null;
        state: MarkedStudent['state'];
        note: string | null;
        source: MarkedStudent['source'];
      }>(
        `SELECT m.student_id, m.period_id, m.state, m.note, m.source
           FROM attendance_mark m
           JOIN student s ON s.id = m.student_id
          WHERE m.attendance_date = ${date}
            AND ${filter.sql}${section}
          -- Ordered by the database. A client that sorted its own copy would be
          -- ordering whatever arrived rather than the register.
          ORDER BY m.student_id, m.period_id NULLS FIRST`,
        params,
      );
      return result.rows;
    });

    /*
     * The calendar beside the marks (S3-API-34), so a holiday reads as a
     * holiday and not as forty children nobody marked. The section's campus
     * when a section is asked about; otherwise every campus this person
     * belongs to, which is where the students they reach are.
     */
    const campus = query.sectionId
      ? await this.db.withTenant(tenantId, async (client) => {
          const { rows: found } = await client.query<{ branch_id: string }>(
            'SELECT c.branch_id FROM section sec JOIN class c ON c.id = sec.class_id WHERE sec.id = $1',
            [query.sectionId],
          );
          return found.map((r) => r.branch_id);
        })
      : undefined;
    const calendar = await this.calendar.onDay(tenantId, userId, query.date, campus);

    return {
      date: query.date,
      calendar,
      marks: rows.map((row) => ({
        studentId: row.student_id,
        periodId: row.period_id,
        state: row.state,
        note: row.note,
        source: row.source,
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
     * A remark, or nothing at all.
     *
     * NULL is "leave the remark alone", which the upsert's coalesce honours. A
     * blank string becomes NULL rather than becoming an empty remark, so there
     * is one representation of "no remark" in the column and no way for a
     * submission to clear one. That second part is deliberate: a batch may have
     * been sitting on a phone since this morning, and letting a blank field
     * delete a remark typed since would be the same erasure the coalesce is
     * there to prevent, just spelled differently.
     */
    const notes = p(body.marks.map((m) => m.note?.trim() || null));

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
        SELECT m.student_id, m.period_id, m.state, m.note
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
              -- coalesce, not assignment. A submission that carries no remark
              -- is correcting the state, and wiping the reason somebody typed
              -- beside it would be the worse of the two surprises. Read from
              -- the table rather than from the prior CTE on purpose: ON
              -- CONFLICT sees the row as it is now, so a remark another request
              -- committed a moment ago survives this one.
              note = coalesce(excluded.note, attendance_mark.note)
          -- The clause the schema's trigger hints at. Without it a bus feed
          -- syncing after a teacher raises, which is right for a mistake and
          -- wrong for a normal Tuesday.
          WHERE attendance_source_rank(excluded.source)
                >= attendance_source_rank(attendance_mark.source)
        RETURNING student_id, period_id, state, note
      )
      SELECT a.student_id,
             a.period_id,
             a.branch_id,
             (u.student_id IS NOT NULL) AS applied,
             -- Whether there was a mark before this statement, not the xmax
             -- trick: system columns cannot be retrieved from a partitioned
             -- table, and the prior mark answers the question more directly.
             (pr.student_id IS NULL) AS inserted,
             -- Gated on the write having happened at all. A bus feed that was
             -- outranked writes nothing, and comparing the mark on file against
             -- the nothing it returned reads as a change - which is how an
             -- ordinary Tuesday used to put "changed to present by bus" in the
             -- audit trail of a mark the bus never touched.
             (u.student_id IS NOT NULL
              AND pr.student_id IS NOT NULL
              AND pr.state IS DISTINCT FROM u.state) AS state_changed,
             -- u.note is the remark after the coalesce, so this is the remark
             -- that is now on the row against the one that was.
             (u.student_id IS NOT NULL
              AND pr.student_id IS NOT NULL
              AND pr.note IS DISTINCT FROM u.note) AS note_changed,
             (u.student_id IS NOT NULL
              AND (pr.student_id IS NULL
                   OR pr.state IS DISTINCT FROM u.state
                   OR pr.note IS DISTINCT FROM u.note)) AS changed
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
        for (const row of rows.filter((r) => r.state_changed || r.note_changed)) {
          audit({
            action: 'attendance.corrected',
            entityType: 'student',
            entityId: row.student_id,
            branchId: row.branch_id,
            summary: this.correction(body, source, row),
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

    // A child newly marked absent: their guardians hear it (S3-MOB-10). A replay
    // or an unchanged mark is not news, and the notification is keyed per child
    // per day besides.
    const absent = new Set(
      body.marks.filter((mark) => mark.state === 'absent').map((mark) => mark.studentId),
    );
    const news = written.outcomes
      .filter((o) => (o.outcome === 'created' || o.outcome === 'updated') && absent.has(o.studentId))
      .map((o) => o.studentId);
    if (news.length) void this.notifications.absences(tenantId, news, body.date);

    return { date: body.date, ...written.counts, results: written.outcomes };
  }

  /**
   * Sets the remark beside one mark, and touches nothing else on it.
   *
   * Not the batch with one child in it, which is what it used to be: that
   * recorded a mark too, with whatever state the child had on screen, so a
   * teacher who typed "dentist" beside a child they had not marked yet had
   * marked them - and the register's "taken for N" counted them.
   *
   * **A remark needs a mark.** It is the margin of the register (0028), and the
   * column it lives in is on the mark: a row with a remark and no state would
   * be a mark that says nothing about whether the child was in the room, and
   * every count of the register would have to learn to skip it. So a remark on
   * a day nobody has marked is refused with a 409 rather than quietly creating
   * the mark it would need. The register carries it instead, when it is sent.
   *
   * **Saving the same text twice writes nothing.** A retry after a lost reply
   * is not a correction, so it neither updates the row nor adds to the audit
   * trail - the same judgement the batch makes about a replay, without the
   * batch's "a device synced" event, which is about devices and not about a box
   * being saved again.
   *
   * Reach is the guard's: the route declares the student, so a teacher may set
   * a remark for their own sections and no further, and a student in another
   * school is out of reach the same way - row level security makes it nobody.
   */
  async setRemark(
    tenantId: string,
    target: AttendanceRemarkTarget,
    period: AttendanceRemarkPeriod,
    body: SetAttendanceRemark,
  ): Promise<AttendanceRemark> {
    const note = body.note.trim();
    const periodId = period.periodId ?? null;
    const answer = (outcome: AttendanceRemark['outcome']): AttendanceRemark => ({
      studentId: target.studentId,
      date: target.date,
      periodId,
      note,
      outcome,
    });

    try {
      return await this.db.mutate(async (client, audit) => {
        const mark = await this.markFor(client, tenantId, target, periodId);
        if (!mark) throw new NoMark();
        if (mark.note === note) throw new Unchanged();

        await client.query(
          `UPDATE attendance_mark SET note = $1
            WHERE id = $2 AND attendance_date = $3`,
          [note, mark.id, target.date],
        );

        const outcome = mark.note === null ? 'added' : 'changed';
        audit({
          action: 'attendance.remark_set',
          entityType: 'student',
          entityId: target.studentId,
          branchId: mark.branch_id,
          // What happened, never what it says - the same rule as a correction.
          // The audit trail is read by people the attendance mask does not
          // cover, and a remark copied here has left the column written for it.
          summary:
            outcome === 'added'
              ? `A remark was added to the attendance for ${target.date}`
              : `The remark on the attendance for ${target.date} was changed`,
          after: { date: target.date, periodId, outcome },
        });
        return answer(outcome);
      });
    } catch (error) {
      if (error instanceof Unchanged) return answer('unchanged');
      if (error instanceof NoMark) {
        throw new ConflictException(
          `There is no mark for this student on ${target.date} yet, and a remark is written ` +
            'beside a mark. Send it with the register; nothing was recorded.',
        );
      }
      throw error;
    }
  }

  /**
   * Removes the remark beside one mark. The mark stays.
   *
   * Idempotent, and answered the same way whether there was a remark or not:
   * what was asked for is "no remark here", and that is now true. A console
   * that retries a delete whose reply it lost must not be told it failed, and
   * a mark with no remark - or no mark at all - has nothing to remove, so
   * nothing is written and nothing is audited.
   */
  async clearRemark(
    tenantId: string,
    target: AttendanceRemarkTarget,
    period: AttendanceRemarkPeriod,
  ): Promise<void> {
    const periodId = period.periodId ?? null;
    try {
      await this.db.mutate(async (client, audit) => {
        const mark = await this.markFor(client, tenantId, target, periodId);
        if (!mark || mark.note === null) throw new Unchanged();

        await client.query(
          `UPDATE attendance_mark SET note = NULL
            WHERE id = $1 AND attendance_date = $2`,
          [mark.id, target.date],
        );
        audit({
          action: 'attendance.remark_cleared',
          entityType: 'student',
          entityId: target.studentId,
          branchId: mark.branch_id,
          summary: `The remark on the attendance for ${target.date} was removed`,
          after: { date: target.date, periodId },
        });
      });
    } catch (error) {
      if (error instanceof Unchanged) return;
      throw error;
    }
  }

  /**
   * The one mark a remark is beside, locked for the rest of the transaction.
   *
   * FOR UPDATE so a register arriving at the same moment waits for this rather
   * than reading the remark from before it. Row level security is what keeps
   * it to this school; the tenant is in the WHERE as well because the natural
   * key's index leads with it.
   */
  private async markFor(
    client: PoolClient,
    tenantId: string,
    target: AttendanceRemarkTarget,
    periodId: string | null,
  ): Promise<{ id: string; branch_id: string; note: string | null } | undefined> {
    const { rows } = await client.query<{ id: string; branch_id: string; note: string | null }>(
      `SELECT id, branch_id, note FROM attendance_mark
        WHERE tenant_id = $1
          AND student_id = $2
          AND attendance_date = $3
          AND period_id IS NOT DISTINCT FROM $4::uuid
        FOR UPDATE`,
      [tenantId, target.studentId, target.date, periodId],
    );
    return rows[0];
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

  /**
   * What a correction says it corrected.
   *
   * Which half changed, and never the remark itself. The audit trail is read
   * through its own module by people the attendance field mask does not apply
   * to, and a remark copied into a summary is a remark that has left the column
   * whose permissions were written for it.
   */
  private correction(body: SubmitAttendanceBatch, source: string, row: ResultRow): string {
    if (!row.state_changed) {
      return `The remark on the attendance for ${body.date} was changed by ${source}`;
    }
    return (
      `Attendance for ${body.date} changed to ${this.stateOf(body, row)} by ${source}` +
      (row.note_changed ? '; the remark beside it was changed too' : '')
    );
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

/**
 * A remark write that would change nothing.
 *
 * Thrown rather than returned because mutate() refuses a transaction that
 * records nothing - rightly, for every write that happened. This one did not
 * happen, and the way to say so is to leave the transaction without a write in
 * it, not to invent an event for it.
 */
class Unchanged extends Error {
  constructor() {
    super('the remark already says this');
    this.name = 'Unchanged';
  }
}

/** A remark for a day with no mark to put it beside. */
class NoMark extends Error {
  constructor() {
    super('no mark to write a remark beside');
    this.name = 'NoMark';
  }
}
