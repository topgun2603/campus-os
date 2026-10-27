import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { translateLearning } from './library.service';
import { SCHOOL_TIMEZONE, schoolDay } from '../dash/dash.service';
import type {
  LearningStreak,
  LessonProgress,
  MarkCheckpoint,
  ProgressRecord,
  ProgressSyncResult,
  StudentLessonProgress,
  SyncProgress,
} from './learning.dto';

interface ProgressRow {
  student_id: string;
  content_item_id: string;
  furthest_position_ms: string;
  watched_ms: string;
  first_opened_at: Date;
  completed_at: Date | null;
  score_percent: number | null;
  attempts: number;
}

/**
 * How far a child got, written from a phone that may have been offline.
 *
 * THE ONE DECISION IN THIS FILE THAT CONTRADICTS CLAUDE.md ON ITS FACE.
 *
 * `sync` writes rows through `withTenant`, not through `mutate`, so it records
 * no `audit_event`. CLAUDE.md requires every mutation to write one in the same
 * transaction, and `DatabaseService.mutate`'s own doc comment says to use
 * `withTenant` only for transactions that read. This is the exception 0034
 * argues for at length and the developer ruled on: nineteen hundred children
 * watching video would write millions of audit rows a day describing nothing
 * anybody will ever read, and a trail nobody can read is not a trail.
 *
 * The split 0034 draws, and this file keeps, is between a heartbeat and a
 * decision. Enrolling a child, approving content, publishing a course and
 * marking a checkpoint are decisions; they go through `mutate` here and in
 * courses.service.ts and library.service.ts, and they are audited. A player
 * reporting that a child is now at 4:22 is not a decision anybody made.
 *
 * What replaces the audit row is not nothing. The table keeps
 * `first_opened_at`, `completed_at`, `synced_at`, `last_client_ts` and the
 * device's own `last_idempotency_key`, so the shape of a dispute - when did we
 * hear this, what did the phone claim, which packet was it - is still
 * answerable from the row itself. If a heartbeat audit is ever added, the thing
 * to add is a daily rollup, not a row per packet.
 *
 * A reach violation is NOT a heartbeat, and is recorded. A device sending
 * progress for a child its holder does not reach is the one thing in this
 * endpoint somebody would want to know about.
 *
 * MONOTONICITY IS THE DATABASE'S, NOT THIS FILE'S.
 *
 * Nothing here compares an incoming position against the stored one. The
 * `content_progress_monotonic` trigger clamps: a late packet from earlier in
 * the film cannot rewind a child, a smaller watched total is a device that lost
 * its tally rather than a child who un-watched a lesson, finished stays
 * finished, and a position past the end of the media is pulled back to it. So
 * the upsert below assigns plainly and reads the row back to see what was
 * actually stored. Re-implementing the clamp here would be a second copy of
 * the rule that could disagree with the first, and the first is the one the
 * sync queue depends on.
 *
 * THE DAY IS RECORDED IN THE SAME STATEMENT (S3-API-32).
 *
 * Both writes also record a learning_day (0068) for each child whose stored
 * row actually moved - compared against the row as it stood before the
 * statement, after the trigger's clamp - on the school's day by the server's
 * clock. Only the write can tell "watched more" from "the same packet again",
 * so this is where it is decided, and a replay a week later records nothing.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async sync(
    tenantId: string,
    userId: string,
    body: SyncProgress,
  ): Promise<ProgressSyncResult> {
    /*
     * The same child and lesson twice in one batch.
     *
     * Postgres refuses to let ON CONFLICT DO UPDATE touch one row twice in a
     * statement, and says so in a way nobody could act on. Which of the two
     * packets is meant is the client's question, not ours: a queue should have
     * collapsed them before sending. Refused with the pair named, as the
     * attendance batch does.
     */
    const seen = new Set<string>();
    for (const packet of body.packets) {
      const key = `${packet.studentId}:${packet.contentItemId}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          `Two packets in this batch are for child ${packet.studentId} and lesson ` +
            `${packet.contentItemId}. Collapse them before sending: the furthest position ` +
            'and the largest watched total are the ones that survive anyway.',
        );
      }
      seen.add(key);
    }

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const tenant = p(tenantId);
    const studentIds = p(body.packets.map((k) => k.studentId));
    const contentIds = p(body.packets.map((k) => k.contentItemId));
    const positions = p(body.packets.map((k) => k.furthestPositionMs ?? 0));
    const watched = p(body.packets.map((k) => k.watchedMs ?? 0));
    // The device's own clock decides when it finished, which is the whole point
    // of the table: a phone in a bag all weekend reports on Monday that the
    // lesson was done on Saturday, and the trigger moves first_opened_at back
    // to meet it rather than calling that a contradiction.
    const completions = p(body.packets.map((k) => (k.completed ? k.clientTs : null)));
    const clientTimes = p(body.packets.map((k) => k.clientTs));
    const keys = p(body.packets.map((k) => k.idempotencyKey));
    // The school's day, on our clock: see 0068 for why never the phone's.
    const zone = p(SCHOOL_TIMEZONE);

    /*
     * withTenant, not mutate. See the note at the top of this class - this is
     * the heartbeat, and it is the one write in the API that records nothing.
     */
    const rows = await this.db
      .withTenant(tenantId, async (client) => {
        const result = await client.query<ProgressRow>(
          `WITH incoming AS (
             SELECT * FROM unnest(
               ${studentIds}::uuid[], ${contentIds}::uuid[], ${positions}::bigint[],
               ${watched}::bigint[], ${completions}::timestamptz[], ${clientTimes}::timestamptz[],
               ${keys}::text[]
             ) AS t(student_id, content_item_id, position_ms, watched_ms, completed_at,
                    client_ts, idempotency_key)
           ),
           -- Reach, in the query. A child this person does not reach is simply
           -- not here, and the row count is what tells the caller so.
           allowed AS (
             SELECT i.*, s.branch_id
               FROM incoming i
               JOIN student s ON s.id = i.student_id
              WHERE ${filter.sql}
           ),
           -- The rows as they stood before this statement, from the same
           -- snapshot, so the learning day below can tell a packet that moved
           -- something from a replay the trigger clamped to nothing.
           prior AS (
             SELECT cp.student_id, cp.content_item_id, cp.furthest_position_ms,
                    cp.watched_ms, cp.completed_at
               FROM content_progress cp
               JOIN allowed a
                 ON a.student_id = cp.student_id AND a.content_item_id = cp.content_item_id
           ),
           written AS (
             INSERT INTO content_progress
               (tenant_id, student_id, content_item_id, furthest_position_ms, watched_ms,
                completed_at, last_client_ts, last_idempotency_key)
             SELECT ${tenant}, a.student_id, a.content_item_id, a.position_ms, a.watched_ms,
                    a.completed_at, a.client_ts, a.idempotency_key
               FROM allowed a
             ON CONFLICT (tenant_id, student_id, content_item_id) DO UPDATE
               -- Assigned plainly. content_progress_monotonic clamps every one of
               -- these before the row lands, so there is no GREATEST here and no
               -- second copy of the rule to disagree with it.
               SET furthest_position_ms = excluded.furthest_position_ms,
                   watched_ms = excluded.watched_ms,
                   completed_at = excluded.completed_at,
                   last_client_ts = excluded.last_client_ts,
                   last_idempotency_key = excluded.last_idempotency_key,
                   synced_at = now()
             RETURNING student_id, content_item_id, furthest_position_ms, watched_ms,
                       first_opened_at, completed_at, score_percent, attempts
           ),
           -- What actually moved: the stored row after the clamp against the
           -- one before it. A replay - the same packet again, today or next
           -- week - moves nothing and is not here.
           advanced AS (
             SELECT a.branch_id, w.student_id
               FROM written w
               JOIN allowed a
                 ON a.student_id = w.student_id AND a.content_item_id = w.content_item_id
               LEFT JOIN prior pr
                 ON pr.student_id = w.student_id AND pr.content_item_id = w.content_item_id
              WHERE w.furthest_position_ms > coalesce(pr.furthest_position_ms, 0)
                 OR w.watched_ms > coalesce(pr.watched_ms, 0)
                 OR (w.completed_at IS NOT NULL AND pr.completed_at IS NULL)
           ),
           -- One row per child per school day (0068). Grouped first, because a
           -- batch holding three lessons for one child is one day, and ON
           -- CONFLICT may not touch the same row twice in one statement.
           learned AS (
             INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds, activities)
             SELECT ${tenant}, (array_agg(ad.branch_id))[1], ad.student_id,
                    (now() AT TIME ZONE ${zone})::date, ARRAY['lesson'], count(*)
               FROM advanced ad
              GROUP BY ad.student_id
             ON CONFLICT (tenant_id, student_id, learned_on) DO UPDATE
               SET activities = learning_day.activities + excluded.activities,
                   kinds = ARRAY(SELECT DISTINCT unnest(learning_day.kinds || excluded.kinds) ORDER BY 1),
                   last_at = now()
             RETURNING student_id
           )
           SELECT * FROM written`,
          params,
        );
        return result.rows;
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    const landed = new Map(rows.map((row) => [`${row.student_id}:${row.content_item_id}`, row]));
    const skipped = body.packets.filter(
      (k) => !landed.has(`${k.studentId}:${k.contentItemId}`),
    );

    /*
     * The batch is not refused for the packets that were out of reach.
     *
     * The attendance batch refuses whole, and that is right there: a teacher is
     * looking at the screen and can be told. This is a queue draining in the
     * background, and a device cannot fix a reach problem by retrying - so
     * refusing the lot would throw away the packets that were fine and the
     * queue would resend them forever. The accepted ones are reported one by
     * one so the device clears exactly what landed.
     *
     * Recorded in a transaction of its own, because the write above had none to
     * attach to. A device sending another family's child is the one event in
     * this endpoint worth a row.
     */
    if (skipped.length) {
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'content.progress_refused',
          entityType: 'content_progress',
          summary:
            `${skipped.length} of ${body.packets.length} progress packets named children ` +
            'outside this person’s reach and were dropped',
          after: {
            studentIds: [...new Set(skipped.map((k) => k.studentId))].slice(0, 20),
            packets: skipped.length,
          },
        });
        return Promise.resolve();
      });
    }

    return {
      records: body.packets
        .map((k) => landed.get(`${k.studentId}:${k.contentItemId}`))
        .filter((row): row is ProgressRow => row !== undefined)
        .map((row) => this.record(row)),
      skipped: skipped.length,
    };
  }

  /**
   * A checkpoint result, which IS one of the auditable decisions.
   *
   * 0034 names four: enrolling a child, approving content, publishing a course
   * and marking a checkpoint. This is the fourth, and the reason it is on the
   * list and the heartbeat is not: a score is a judgement about a child that
   * somebody may dispute, and there are a handful per term rather than
   * thousands a day.
   *
   * The best attempt stands - the trigger sees to that - but the attempt is
   * always counted. A child who sat it three times and scored 40, 80 and 60 has
   * three attempts and an 80, and the audit trail has all three.
   *
   * These are auto-marked multiple-choice inside a lesson, not exam marks. Exam
   * marks are S3-DAT-02 and go nowhere near this table, which is why there is
   * no path from here to anything a report card reads.
   */
  async markCheckpoint(
    tenantId: string,
    userId: string,
    body: MarkCheckpoint,
  ): Promise<ProgressRecord> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const tenant = p(tenantId);
    const student = p(body.studentId);
    const content = p(body.contentItemId);
    const score = p(body.scorePercent);
    const clientTs = p(body.clientTs);
    const key = p(body.idempotencyKey);
    const zone = p(SCHOOL_TIMEZONE);

    const row = await this.db
      .mutate(async (client, audit) => {
        /*
         * The kind is checked, because the column is not kind-specific and a
         * score on a video is a number nobody can explain. 0034 constrains a
         * score to needing an attempt and to being a percentage; what it cannot
         * constrain is that the content is actually a checkpoint, because that
         * lives in another table.
         */
        const item = await client.query<{ kind: string; title: string; branch_id: string | null }>(
          'SELECT kind, title, branch_id FROM content_item WHERE id = $1',
          [body.contentItemId],
        );
        const found = item.rows[0];
        if (!found) throw new NotFoundException('No such library item.');
        if (found.kind !== 'checkpoint') {
          throw new BadRequestException(
            `"${found.title}" is a ${found.kind}, not a checkpoint. A score against a video ` +
              'is a number nobody can explain.',
          );
        }

        const { rows } = await client.query<ProgressRow & { previous_score: number | null; replayed: boolean }>(
          `WITH allowed AS (
             SELECT s.id, s.branch_id FROM student s WHERE s.id = ${student} AND ${filter.sql}
           ),
           prior AS (
             SELECT score_percent, attempts, last_idempotency_key FROM content_progress
              WHERE student_id = ${student} AND content_item_id = ${content}
           ),
           written AS (
             INSERT INTO content_progress
               (tenant_id, student_id, content_item_id, furthest_position_ms, watched_ms,
                completed_at, score_percent, attempts, last_client_ts, last_idempotency_key)
             SELECT ${tenant}, a.id, ${content}, 0, 0, ${clientTs}, ${score}, 1,
                    ${clientTs}, ${key}
               FROM allowed a
             ON CONFLICT (tenant_id, student_id, content_item_id) DO UPDATE
               -- A new sitting always counts; the trigger keeps the better score
               -- and refuses to let the count go backwards. The sitting the row
               -- last stored arriving again - a phone that lost our reply, or a
               -- parent pressing send twice - is the same sitting, not another
               -- attempt (S3-API-45).
               SET score_percent = excluded.score_percent,
                   attempts = content_progress.attempts
                     + CASE WHEN content_progress.last_idempotency_key = excluded.last_idempotency_key
                            THEN 0 ELSE 1 END,
                   completed_at = excluded.completed_at,
                   last_client_ts = excluded.last_client_ts,
                   last_idempotency_key = excluded.last_idempotency_key,
                   synced_at = now()
             RETURNING student_id, content_item_id, furthest_position_ms, watched_ms,
                       first_opened_at, completed_at, score_percent, attempts
           ),
           -- A sitting is a day of learning (0068) - unless it is the last
           -- sitting arriving again, which is what a phone that lost our reply
           -- sends. The key the row last stored is how a replay is told apart.
           learned AS (
             INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds)
             SELECT ${tenant}, a.branch_id, w.student_id, (now() AT TIME ZONE ${zone})::date,
                    ARRAY['checkpoint']
               FROM written w
               JOIN allowed a ON a.id = w.student_id
              WHERE NOT EXISTS (SELECT 1 FROM prior pr WHERE pr.last_idempotency_key = ${key})
             ON CONFLICT (tenant_id, student_id, learned_on) DO UPDATE
               SET activities = learning_day.activities + 1,
                   kinds = ARRAY(SELECT DISTINCT unnest(learning_day.kinds || excluded.kinds) ORDER BY 1),
                   last_at = now()
             RETURNING student_id
           )
           SELECT w.*, pr.score_percent AS previous_score,
                  COALESCE(pr.last_idempotency_key = ${key}, FALSE) AS replayed
             FROM written w LEFT JOIN prior pr ON TRUE`,
          params,
        );

        const written = rows[0];
        // Out of reach reads exactly like a child who does not exist, which is
        // the same answer row level security gives for another school's.
        if (!written) throw new NotFoundException('No such child at this school.');

        // The sitting is in the trail from the first time it arrived. Saying so
        // again under the same action would read as a second attempt, so a
        // resend is recorded as what it is - and every mutation is audited.
        if (written.replayed) {
          audit({
            action: 'content.checkpoint_resent',
            entityType: 'student',
            entityId: body.studentId,
            branchId: found.branch_id ?? undefined,
            summary:
              `Checkpoint "${found.title}" sent again; still attempt ${written.attempts}, ` +
              'no attempt used',
            after: { contentItemId: body.contentItemId, attempts: written.attempts },
          });
          return written;
        }

        audit({
          action: 'content.checkpoint_marked',
          entityType: 'student',
          entityId: body.studentId,
          branchId: found.branch_id ?? undefined,
          summary:
            `Checkpoint "${found.title}" scored ${body.scorePercent}% on attempt ` +
            `${written.attempts}` +
            (written.previous_score !== null && written.score_percent !== body.scorePercent
              ? `; the best attempt on file stays at ${written.score_percent}%`
              : ''),
          before:
            written.previous_score === null
              ? undefined
              : { scorePercent: written.previous_score, attempts: written.attempts - 1 },
          after: {
            contentItemId: body.contentItemId,
            submitted: body.scorePercent,
            scorePercent: written.score_percent,
            attempts: written.attempts,
          },
        });

        return written;
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.record(row);
  }

  /**
   * One child's stored row for every lesson in a course, in playlist order.
   *
   * Reach is the guard's: the route declares the student, so by the time this
   * runs the caller reaches them - a class teacher's own section, a parent's
   * own child, a pupil's own record. Nothing here widens or narrows that.
   *
   * Every lesson comes back, started or not, because the screen this serves is
   * the playlist: a lesson with no row is a lesson to start, not one to hide.
   * `open` is worked out from the same rows, so "locked until the previous is
   * complete" is a fact the phone is told rather than one it guesses from the
   * tallies it happens to have kept.
   */
  async lessons(
    tenantId: string,
    courseId: string,
    studentId: string,
  ): Promise<StudentLessonProgress> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      // Row level security answers the same for another school's course as
      // for one that does not exist, and so does this.
      const course = await client.query('SELECT 1 FROM course WHERE id = $1', [courseId]);
      if (!course.rowCount) throw new NotFoundException('No such course.');

      const { rows: found } = await client.query<
        Partial<ProgressRow> & {
          id: string;
          item_id: string;
          position: number;
          title: string;
          kind: LessonProgress['kind'];
          duration_seconds: number | null;
          is_required: boolean;
          locked_until_previous_complete: boolean;
          has_row: boolean;
        }
      >(
        `SELECT ci.id, ci.content_item_id AS item_id, ci.position, c.title, c.kind,
                c.duration_seconds, ci.is_required, ci.locked_until_previous_complete,
                cp.student_id IS NOT NULL AS has_row,
                cp.student_id, cp.content_item_id, cp.furthest_position_ms, cp.watched_ms,
                cp.first_opened_at, cp.completed_at, cp.score_percent, cp.attempts
           FROM course_item ci
           JOIN content_item c ON c.id = ci.content_item_id
           LEFT JOIN content_progress cp
             ON cp.content_item_id = ci.content_item_id AND cp.student_id = $2
          WHERE ci.course_id = $1
          ORDER BY ci.position`,
        [courseId, studentId],
      );
      return found;
    });

    let previousComplete = true;
    const lessons = rows.map((row): LessonProgress => {
      const progress = row.has_row ? this.record(row as ProgressRow) : null;
      const open = !row.locked_until_previous_complete || previousComplete;
      previousComplete = progress?.completedAt != null;
      return {
        id: row.id,
        contentItemId: row.item_id,
        position: row.position,
        title: row.title,
        kind: row.kind,
        durationSeconds: row.duration_seconds,
        isRequired: row.is_required,
        lockedUntilPreviousComplete: row.locked_until_previous_complete,
        open,
        progress,
      };
    });

    return { courseId, studentId, lessons };
  }

  /**
   * The days a learner learned, as the student app's streak card draws them
   * (S3-API-32): the run up to today, the best run there has been, and a dot
   * for each of the last few days.
   *
   * Read from learning_day (0068), which the two writes above fill in the
   * statement that records the progress - so a replay, which advances
   * nothing, was never a day. Reach is the guard's: the route declares the
   * student, so a pupil reads their own, a parent their own child's and a
   * class teacher their own section's; a classmate is refused before this.
   *
   * A day the learner learned counts whatever day it is - a Sunday spent on
   * fractions is a day - but a weekday the campus never opens (S3-API-46,
   * campus_off_days) does not break a run: Saturday and Monday are in a row
   * when Sunday is off. The streak is about the learner, so only the
   * campus's standing week bridges a gap; an ordinary missed weekday and a
   * holiday on the calendar still end it.
   */
  async streak(tenantId: string, studentId: string, span: number): Promise<LearningStreak> {
    const today = schoolDay(new Date());
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        best: number;
        current: number;
        last: string | null;
        recent: string[];
        off_days: number[];
      }>(
        `WITH d AS (
           SELECT learned_on FROM learning_day WHERE student_id = $1
         ),
         off AS (
           SELECT campus_off_days(s.branch_id) AS days FROM student s WHERE s.id = $1
         ),
         prev AS (
           SELECT learned_on, lag(learned_on) OVER (ORDER BY learned_on) AS before FROM d
         ),
         -- A learned day starts a new run unless every day since the last
         -- learned one was a weekday the campus never opens.
         linked AS (
           SELECT p.learned_on,
                  CASE
                    WHEN p.before IS NULL THEN 1
                    WHEN NOT EXISTS (
                      SELECT 1
                        FROM generate_series(
                               (p.before + 1)::timestamp, (p.learned_on - 1)::timestamp,
                               interval '1 day') g
                       WHERE NOT (EXTRACT(ISODOW FROM g)::int = ANY (SELECT unnest(days) FROM off))
                    ) THEN 0
                    ELSE 1
                  END AS starts_run
             FROM prev p
         ),
         -- Gaps and islands: a run is the days between two starts.
         runs AS (
           SELECT max(learned_on) AS ends, count(*)::int AS length
             FROM (SELECT learned_on,
                          sum(starts_run) OVER (ORDER BY learned_on) AS run
                     FROM linked) numbered
            GROUP BY run
         )
         SELECT coalesce((SELECT max(length) FROM runs), 0) AS best,
                -- The run that reaches today, or the last school day before it
                -- while today is still empty. Anything older has ended.
                coalesce((SELECT length FROM runs
                           WHERE ends <= $2::date
                             AND NOT EXISTS (
                               SELECT 1
                                 FROM generate_series(
                                        (ends + 1)::timestamp, ($2::date - 1)::timestamp,
                                        interval '1 day') g
                                WHERE NOT (EXTRACT(ISODOW FROM g)::int = ANY (SELECT unnest(days) FROM off)))
                           ORDER BY ends DESC LIMIT 1), 0) AS current,
                coalesce((SELECT days FROM off), ARRAY[7]::smallint[]) AS off_days,
                (SELECT to_char(max(learned_on), 'YYYY-MM-DD') FROM d) AS last,
                ARRAY(SELECT to_char(learned_on, 'YYYY-MM-DD') FROM d
                       WHERE learned_on > $2::date - $3::int AND learned_on <= $2::date) AS recent`,
        [studentId, today, span],
      );
      return rows[0];
    });

    const recent = new Set(row?.recent ?? []);
    const offDays = row?.off_days ?? [7];
    const days = Array.from({ length: span }, (_, i) => {
      const date = shiftDay(today, i - span + 1);
      return { date, learned: recent.has(date), off: offDays.includes(isoWeekday(date)) };
    });
    return {
      studentId,
      today,
      timeZone: SCHOOL_TIMEZONE,
      current: row?.current ?? 0,
      best: row?.best ?? 0,
      learnedToday: recent.has(today),
      lastLearnedOn: row?.last ?? null,
      offDays,
      days,
    };
  }

  private record(row: ProgressRow): ProgressRecord {
    return {
      studentId: row.student_id,
      contentItemId: row.content_item_id,
      // bigint comes back as a string from pg, because 2^53 is not far enough
      // away to be safe in general. Milliseconds of video are, so Number here
      // is honest rather than lazy.
      furthestPositionMs: Number(row.furthest_position_ms),
      watchedMs: Number(row.watched_ms),
      firstOpenedAt: row.first_opened_at.toISOString(),
      completedAt: row.completed_at?.toISOString() ?? null,
      scorePercent: row.score_percent,
      attempts: row.attempts,
    };
  }
}

/** A YYYY-MM-DD day moved by whole days, on the calendar rather than the clock. */
function shiftDay(day: string, by: number): string {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

/** ISO weekday of a YYYY-MM-DD day: Monday 1 to Sunday 7. */
function isoWeekday(day: string): number {
  return new Date(day + 'T00:00:00Z').getUTCDay() || 7;
}
