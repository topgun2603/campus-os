import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { placementWithin, ScopeService } from '../authz/scope.service';
import type { StudentScope } from '../authz/scope.service';
import { NotificationsService } from '../notifications/notifications.service';
import { fileInfo } from './homework-files.service';
import type { HomeworkFileRow } from './homework-files.service';
import type {
  HandInHomework,
  HomeworkDetail,
  HomeworkFileInfo,
  HomeworkForStudent,
  HomeworkFormat,
  HomeworkHandInResult,
  HomeworkKind,
  HomeworkMarkingEntry,
  HomeworkMarkResult,
  HomeworkPupilState,
  HomeworkRosterEntry,
  HomeworkSetResult,
  HomeworkSetSummary,
  MarkHomework,
  SetHomework,
} from './homework.dto';

/** The most a pupil's list returns: a school year of homework and then some. */
const LIST_LIMIT = 500;

interface DetailRow {
  id: string;
  kind: HomeworkKind;
  title: string;
  subject_id: string | null;
  subject_name: string | null;
  instructions: string;
  set_by_user_id: string;
  set_by_name: string;
  section_id: string;
  section_name: string;
  created_at: Date;
  due_at: Date;
  max_marks: number | null;
  accepts: HomeworkFormat[];
  branch_id: string;
}

interface StandingRow {
  sub_id: string | null;
  state: 'submitted' | 'returned' | 'marked' | null;
  attempts: number | null;
  marks: string | null;
  feedback: string | null;
  marked_at: Date | null;
  marked_by_name: string | null;
  hand_in_id: string | null;
  text: string | null;
  submitted_at: Date | null;
  received_at: Date | null;
  late: boolean | null;
  past_due: boolean;
}

interface SummaryRow extends DetailRow {
  roster_count: number;
  submitted: number | null;
  marked: number | null;
  returned: number | null;
  late_count: number | null;
  in_section: number | null;
  oldest_unmarked: Date | null;
  past_due: boolean;
}

interface EntryRow {
  id: string;
  homework_id: string;
  student_id: string;
  student_name: string;
  state: 'submitted' | 'returned' | 'marked';
  attempts: number;
  hand_in_id: string;
  submitted_at: Date;
  received_at: Date;
  late: boolean;
  text: string;
  marks: string | null;
  feedback: string | null;
  marked_by_name: string | null;
  marked_at: Date | null;
}

/** The columns of a piece of homework as every screen shows it. `h` is homework. */
const DETAIL_COLUMNS = `
  h.id, h.kind, h.title, h.subject_id, subj.name AS subject_name, h.instructions,
  h.set_by_user_id, u.full_name AS set_by_name, h.section_id,
  c.name || ' ' || sec.name AS section_name, h.created_at, h.due_at, h.max_marks, h.accepts,
  h.branch_id`;

const DETAIL_JOINS = `
  JOIN section sec ON sec.id = h.section_id
  JOIN class c ON c.id = sec.class_id
  JOIN app_user u ON u.id = h.set_by_user_id
  LEFT JOIN subject subj ON subj.id = h.subject_id`;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const num = (n: string | null): number | null => (n === null ? null : Number(n));
const pgCode = (e: unknown): { code?: unknown; constraint?: unknown } =>
  typeof e === 'object' && e !== null ? e : {};

/**
 * Homework: set it, hand it in, mark it. S3-API-35.
 *
 * ## Who may do what is the matrix, and whose is the grant
 *
 *   setting, marking, sending back    smart_lms W  (authoring, as the handoff files it)
 *   reading homework, a hand-in, a mark  smart_lms R
 *   handing in                         homework_submissions W
 *
 * and in every case the rows are the grant's reach: a pupil their own record
 * (own_record), a guardian their own children (own_children), a class
 * teacher their sections (own_sections), a principal the school. Nothing here
 * asks what role somebody has. See the $homework_submissions_note in
 * authz/default-matrix.json for why handing in is a cell of its own.
 *
 * ## Every write is replay-safe on its idempotency key
 *
 * The phone's outbox (S3-MOB-04) sends a write until it hears an answer, so
 * the same request can arrive twice, or a day late after a newer one. Each
 * write's key is stored on the row it made - homework, homework_hand_in,
 * homework_marking - unique per person, and looked up before anything else
 * happens. A key already used answers with where things stand now and
 * `replayed: true`, writes nothing and audits nothing; a key already used for
 * different work is a 409, because a key is one request and a client sending
 * it twice for two things has a bug worth hearing about.
 *
 * ## Late and missing are explicit
 *
 * Late is decided by the database (0073's homework_hand_in_times) from the
 * phone's clock, clamped between when the homework was set and when we heard
 * it - so a child who handed in at 19:55 on a bus with no signal is not late
 * for a 20:00 deadline. Missing is "the due time has passed and nothing was
 * handed in", asked of the clock when it is read rather than stored.
 */
@Injectable()
export class HomeworkService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- reading

  /**
   * Everything set for one pupil, with where they stand on each.
   *
   * Reach is the guard's (the route declares the student). The pupil's own
   * section's homework, and any homework they have a hand-in on - so a pupil
   * who moved section keeps the marks they earned in the old one.
   */
  async forStudent(tenantId: string, studentId: string): Promise<HomeworkForStudent[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DetailRow & StandingRow>(
        `SELECT ${DETAIL_COLUMNS}, ${STANDING_COLUMNS}
           FROM homework h
           ${DETAIL_JOINS}
           ${STANDING_JOINS('$1')}
          WHERE h.section_id = (SELECT st.section_id FROM student st WHERE st.id = $1)
             OR sub.id IS NOT NULL
          ORDER BY h.due_at DESC, h.id
          LIMIT ${LIST_LIMIT}`,
        [studentId],
      );
      return this.items(client, rows);
    });
  }

  /** What this person set, newest due first, counted - for sections still in their reach. */
  async mine(tenantId: string, userId: string): Promise<HomeworkSetSummary[]> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const reach = sectionReach(scope, 2);
    return this.db.withTenant(tenantId, (client) =>
      this.summaries(
        client,
        `h.set_by_user_id = $1 AND ${reach.sql}`,
        [userId, ...reach.params],
        `ORDER BY h.due_at DESC, h.id LIMIT ${LIST_LIMIT}`,
      ),
    );
  }

  /** The hand-ins for one piece of homework, in the order they came - those in reach. */
  async submissions(
    tenantId: string,
    userId: string,
    homeworkId: string,
  ): Promise<HomeworkMarkingEntry[]> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');
    return this.db.withTenant(tenantId, async (client) => {
      await this.visible(client, scope, filter, userId, homeworkId);
      const params = [...filter.params, homeworkId];
      const { rows } = await client.query<EntryRow>(
        `SELECT ${ENTRY_COLUMNS}
           FROM homework_submission sub
           ${ENTRY_JOINS}
          WHERE sub.homework_id = $${params.length} AND ${filter.sql}
          ORDER BY hi.submitted_at, s.full_name, sub.id`,
        params,
      );
      return this.entries(client, rows);
    });
  }

  /**
   * Every pupil the homework is for, with where they stand - missing included.
   * The pupils enrolled in the section now, and anybody who handed in.
   */
  async roster(
    tenantId: string,
    userId: string,
    homeworkId: string,
  ): Promise<HomeworkRosterEntry[]> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');
    return this.db.withTenant(tenantId, async (client) => {
      await this.visible(client, scope, filter, userId, homeworkId);
      const params = [...filter.params, homeworkId];
      const { rows } = await client.query<{
        student_id: string;
        student_name: string;
        admission_no: string;
        sub_id: string | null;
        state: 'submitted' | 'returned' | 'marked' | null;
        late: boolean | null;
        submitted_at: Date | null;
        past_due: boolean;
      }>(
        `SELECT s.id AS student_id, s.full_name AS student_name, s.admission_no,
                sub.id AS sub_id, sub.state, hi.late, hi.submitted_at,
                h.due_at < now() AS past_due
           FROM homework h
           JOIN student s
             ON (s.section_id = h.section_id AND s.status = 'enrolled')
             OR EXISTS (SELECT 1 FROM homework_submission x
                         WHERE x.homework_id = h.id AND x.student_id = s.id)
           LEFT JOIN homework_submission sub ON sub.homework_id = h.id AND sub.student_id = s.id
           LEFT JOIN homework_hand_in hi ON hi.submission_id = sub.id AND hi.attempt = sub.attempts
          WHERE h.id = $${params.length} AND ${filter.sql}
          ORDER BY s.full_name, s.id`,
        params,
      );
      return rows.map((r) => ({
        studentId: r.student_id,
        studentName: r.student_name,
        admissionNo: r.admission_no,
        state: standing(r.state, r.past_due),
        late: r.late ?? false,
        submissionId: r.sub_id,
        submittedAt: iso(r.submitted_at),
      }));
    });
  }

  // ---------------------------------------------------------------- setting

  /**
   * New homework: one piece per section, all on one campus, all in reach.
   *
   * Reach is the placement rule (ScopeService.placementWithin): a class
   * teacher sets for their own sections, a campus grant for its campus. A
   * section out of reach and a section that does not exist are refused in the
   * same words, as the guard refuses rows.
   */
  async set(tenantId: string, userId: string, body: SetHomework): Promise<HomeworkSetResult> {
    const replay = await this.replayedSet(tenantId, userId, body);
    if (replay) return replay;

    if (!(Date.parse(body.dueAt) > Date.parse(body.clientTs))) {
      throw new BadRequestException('The due time is before the homework was set.');
    }
    if (!body.title.trim()) throw new BadRequestException('Homework has a title.');
    const fileIds = uniqueIds(body.attachments?.map((a) => a.uploadId) ?? [], 'attachment');

    const scope = await this.scope.studentScope(tenantId, userId);

    let ids: string[];
    try {
      ids = await this.db.mutate(async (client, audit) => {
        const { rows: sections } = await client.query<{
          id: string;
          branch_id: string;
          label: string;
        }>(
          `SELECT sec.id, sec.branch_id, c.name || ' ' || sec.name AS label
             FROM section sec JOIN class c ON c.id = sec.class_id
            WHERE sec.id = ANY($1::uuid[])`,
          [body.sectionIds],
        );
        if (
          sections.length !== body.sectionIds.length ||
          sections.some((s) => !placementWithin(scope, { branchId: s.branch_id, sectionId: s.id }))
        ) {
          throw new ForbiddenException('Not permitted for this section.');
        }
        const campuses = new Set(sections.map((s) => s.branch_id));
        if (campuses.size > 1) {
          throw new BadRequestException(
            'Set homework for one campus at a time: the sections named are on different campuses.',
          );
        }
        const branchId = sections[0]!.branch_id;

        if (body.subjectId) {
          const { rowCount } = await client.query(
            'SELECT 1 FROM subject WHERE id = $1 AND branch_id = $2',
            [body.subjectId, branchId],
          );
          if (!rowCount) {
            throw new BadRequestException('That subject is not taught at this campus.');
          }
        }

        if (fileIds.length) {
          const { rows: attached } = await client.query<{ id: string }>(
            `UPDATE homework_file SET purpose = 'attachment', branch_id = $2
              WHERE id = ANY($1::uuid[]) AND uploader_user_id = $3 AND purpose IS NULL
              RETURNING id`,
            [fileIds, branchId, userId],
          );
          if (attached.length !== fileIds.length) throw notYourUpload();
        }

        const made: string[] = [];
        for (const section of sections) {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO homework
               (tenant_id, branch_id, section_id, subject_id, kind, title, instructions,
                max_marks, accepts, due_at, set_by_user_id, client_ts, idempotency_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             RETURNING id`,
            [
              tenantId,
              branchId,
              section.id,
              body.subjectId ?? null,
              body.kind ?? 'homework',
              body.title,
              body.instructions ?? '',
              body.maxMarks ?? null,
              [...new Set(body.accepts)],
              body.dueAt,
              userId,
              body.clientTs,
              body.idempotencyKey,
            ],
          );
          const id = rows[0]!.id;
          made.push(id);

          for (const [position, fileId] of fileIds.entries()) {
            await client.query(
              `INSERT INTO homework_attachment (tenant_id, branch_id, homework_id, file_id, position)
               VALUES ($1, $2, $3, $4, $5)`,
              [tenantId, branchId, id, fileId, position],
            );
          }

          audit({
            action: 'homework.set',
            entityType: 'homework',
            entityId: id,
            branchId,
            summary:
              `${body.kind === 'assignment' ? 'An assignment' : 'Homework'} "${body.title}" ` +
              `set for ${section.label}, due ${body.dueAt}`,
            after: {
              sectionId: section.id,
              subjectId: body.subjectId ?? null,
              kind: body.kind ?? 'homework',
              dueAt: body.dueAt,
              maxMarks: body.maxMarks ?? null,
              accepts: body.accepts,
              attachments: fileIds.length,
            },
          });
        }
        return made;
      });
    } catch (error) {
      // The same key twice at once: the second waited on the first's unique
      // row, and is a replay of it.
      if (pgCode(error).constraint === 'homework_once_per_request') {
        const raced = await this.replayedSet(tenantId, userId, body);
        if (raced) return raced;
      }
      throw translateHomework(error);
    }

    // After commit, and not for a replay: the pupils and their guardians hear that
    // homework was set (S3-MOB-10), never what it says.
    void this.notifications.homeworkSet(tenantId, ids);

    return {
      replayed: false,
      homework: await this.db.withTenant(tenantId, (client) =>
        this.summaries(client, 'h.id = ANY($1::uuid[])', [ids], 'ORDER BY sec.name, h.id'),
      ),
    };
  }

  private async replayedSet(
    tenantId: string,
    userId: string,
    body: SetHomework,
  ): Promise<HomeworkSetResult | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; section_id: string }>(
        'SELECT id, section_id FROM homework WHERE set_by_user_id = $1 AND idempotency_key = $2',
        [userId, body.idempotencyKey],
      );
      if (!rows.length) return null;
      const before = new Set(rows.map((r) => r.section_id));
      if (before.size !== body.sectionIds.length || body.sectionIds.some((s) => !before.has(s))) {
        throw new ConflictException(
          'That idempotency key already set homework for other sections. A key is one request.',
        );
      }
      return {
        replayed: true,
        homework: await this.summaries(
          client,
          'h.id = ANY($1::uuid[])',
          [rows.map((r) => r.id)],
          'ORDER BY sec.name, h.id',
        ),
      };
    });
  }

  // -------------------------------------------------------------- handing in

  /**
   * A pupil's hand-in, or a guardian's for their child. Idempotent on the key.
   *
   * The first hand-in makes the pupil's standing row; a later one - after the
   * teacher sent it back, or before they marked it, because a photo was
   * forgotten - is the next attempt and replaces what the teacher will see.
   * Work already marked is refused: changing it is the teacher's to allow, by
   * sending it back.
   */
  async handIn(
    tenantId: string,
    userId: string,
    homeworkId: string,
    body: HandInHomework,
  ): Promise<HomeworkHandInResult> {
    const replay = await this.replayedHandIn(tenantId, userId, homeworkId, body);
    if (replay) return replay;

    const text = body.text ?? '';
    const fileIds = uniqueIds(body.files?.map((f) => f.uploadId) ?? [], 'file');
    if (!text.trim() && !fileIds.length) {
      throw new BadRequestException('A hand-in has some text or a file in it.');
    }

    try {
      await this.db.mutate(async (client, audit) => {
        const { rows: found } = await client.query<{
          id: string;
          branch_id: string;
          section_id: string;
          accepts: HomeworkFormat[];
          title: string;
          student_section: string | null;
          student_user: string | null;
          handed_in_before: boolean;
        }>(
          `SELECT h.id, h.branch_id, h.section_id, h.accepts, h.title,
                  s.section_id AS student_section, s.user_id AS student_user,
                  EXISTS (SELECT 1 FROM homework_submission x
                           WHERE x.homework_id = h.id AND x.student_id = s.id) AS handed_in_before
             FROM homework h JOIN student s ON s.id = $2
            WHERE h.id = $1`,
          [homeworkId, body.studentId],
        );
        const h = found[0];
        // Another school's homework is not in the table; another section's
        // is not this pupil's. Both are "not for them".
        if (!h || (h.student_section !== h.section_id && !h.handed_in_before)) {
          throw new NotFoundException('No such homework for this pupil.');
        }

        if (text.trim() && !h.accepts.includes('text')) {
          throw new BadRequestException('This homework is not handed in as typed text.');
        }

        if (fileIds.length) {
          const { rows: files } = await client.query<{
            id: string;
            kind: 'photo' | 'pdf';
            uploader_user_id: string;
            purpose: string | null;
          }>(
            `SELECT id, kind, uploader_user_id, purpose FROM homework_file
              WHERE id = ANY($1::uuid[]) FOR UPDATE`,
            [fileIds],
          );
          if (
            files.length !== fileIds.length ||
            files.some((f) => f.uploader_user_id !== userId || f.purpose !== null)
          ) {
            throw notYourUpload();
          }
          if (files.some((f) => f.kind === 'photo') && !h.accepts.includes('photo')) {
            throw new BadRequestException('This homework is not handed in as a photo.');
          }
          if (files.some((f) => f.kind === 'pdf') && !h.accepts.includes('file')) {
            throw new BadRequestException('This homework is not handed in as a file.');
          }
        }

        const lock = () =>
          client.query<{
            id: string;
            state: 'submitted' | 'returned' | 'marked';
            attempts: number;
            marks: string | null;
            feedback: string | null;
          }>(
            `SELECT id, state, attempts, marks, feedback FROM homework_submission
              WHERE homework_id = $1 AND student_id = $2 FOR UPDATE`,
            [homeworkId, body.studentId],
          );

        let before = (await lock()).rows[0];
        let submissionId!: string;
        let attempt!: number;
        if (!before) {
          const { rows: made } = await client.query<{ id: string }>(
            `INSERT INTO homework_submission
               (tenant_id, branch_id, homework_id, student_id, state, attempts)
             VALUES ($1, $2, $3, $4, 'submitted', 1)
             ON CONFLICT ON CONSTRAINT homework_submission_once_per_pupil DO NOTHING
             RETURNING id`,
            [tenantId, h.branch_id, homeworkId, body.studentId],
          );
          if (made[0]) {
            submissionId = made[0].id;
            attempt = 1;
          } else {
            // Somebody else's first hand-in landed in between: this is the next.
            before = (await lock()).rows[0];
          }
        }
        if (before) {
          if (before.state === 'marked') {
            throw new ConflictException(
              'This homework has been marked. The teacher can send it back to be done again.',
            );
          }
          submissionId = before.id;
          attempt = before.attempts + 1;
          await client.query(
            `UPDATE homework_submission
                SET state = 'submitted', attempts = $2, marks = NULL, feedback = NULL,
                    marked_by_user_id = NULL, marked_at = NULL
              WHERE id = $1`,
            [submissionId, attempt],
          );
        }

        const { rows: handed } = await client.query<{
          id: string;
          submitted_at: Date;
          late: boolean;
        }>(
          // submitted_at and late are placeholders: 0073's trigger decides both.
          `INSERT INTO homework_hand_in
             (tenant_id, branch_id, submission_id, attempt, text, submitted_by_user_id,
              client_ts, submitted_at, late, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, false, $8)
           RETURNING id, submitted_at, late`,
          [
            tenantId,
            h.branch_id,
            submissionId,
            attempt,
            text,
            userId,
            body.clientTs,
            body.idempotencyKey,
          ],
        );
        const handIn = handed[0]!;

        if (fileIds.length) {
          await client.query(
            `UPDATE homework_file SET purpose = 'hand_in', hand_in_id = $2, branch_id = $3
              WHERE id = ANY($1::uuid[])`,
            [fileIds, handIn.id, h.branch_id],
          );
        }

        const byPupil = h.student_user === userId;
        audit({
          action: 'homework.handed_in',
          entityType: 'homework_submission',
          entityId: submissionId,
          branchId: h.branch_id,
          // Never the text: it is the child's answer, and the trail is read
          // by other people.
          summary:
            `"${h.title}" handed in${byPupil ? '' : ' on the pupil’s behalf'}` +
            (attempt > 1 ? `, attempt ${attempt}` : '') +
            (handIn.late ? ', late' : ''),
          before: before
            ? {
                state: before.state,
                attempts: before.attempts,
                marks: num(before.marks),
                feedback: before.feedback,
              }
            : undefined,
          after: {
            homeworkId,
            studentId: body.studentId,
            attempt: attempt,
            submittedAt: handIn.submitted_at.toISOString(),
            clientTs: body.clientTs,
            late: handIn.late,
            files: fileIds.length,
            typed: text.trim().length > 0,
          },
        });
      });
    } catch (error) {
      if (pgCode(error).constraint === 'homework_hand_in_once_per_key') {
        const raced = await this.replayedHandIn(tenantId, userId, homeworkId, body);
        if (raced) return raced;
      }
      throw translateHomework(error);
    }

    return { replayed: false, item: await this.item(tenantId, homeworkId, body.studentId) };
  }

  private async replayedHandIn(
    tenantId: string,
    userId: string,
    homeworkId: string,
    body: HandInHomework,
  ): Promise<HomeworkHandInResult | null> {
    const prior = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ homework_id: string; student_id: string }>(
        `SELECT sub.homework_id, sub.student_id
           FROM homework_hand_in i JOIN homework_submission sub ON sub.id = i.submission_id
          WHERE i.submitted_by_user_id = $1 AND i.idempotency_key = $2`,
        [userId, body.idempotencyKey],
      );
      return rows[0];
    });
    if (!prior) return null;
    if (prior.homework_id !== homeworkId || prior.student_id !== body.studentId) {
      throw new ConflictException(
        'That idempotency key already handed in other work. A key is one hand-in.',
      );
    }
    return { replayed: true, item: await this.item(tenantId, homeworkId, body.studentId) };
  }

  // ----------------------------------------------------------------- marking

  /**
   * A mark, a corrected mark, or a hand-in sent back with a note.
   *
   * Reach is checked here rather than by the guard, because the id is a
   * submission's: the hand-in's pupil must be in the marker's reach, and one
   * who is not - another section, another school, an id that names nothing -
   * is "no such hand-in" alike.
   */
  async mark(
    tenantId: string,
    userId: string,
    submissionId: string,
    body: MarkHomework,
  ): Promise<HomeworkMarkResult> {
    const replay = await this.replayedMark(tenantId, userId, submissionId, body);
    if (replay) return replay;

    const sendBack = body.returnForRedo === true;
    const feedback = body.feedback?.trim() ? body.feedback : null;
    if (sendBack && body.marks !== undefined) {
      throw new BadRequestException('Work sent back to be done again has no mark.');
    }
    if (sendBack && !feedback) {
      throw new BadRequestException('Say what to do again: sending work back needs a note.');
    }

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    try {
      await this.db.mutate(async (client, audit) => {
        const params = [...filter.params, submissionId];
        const { rows } = await client.query<{
          id: string;
          state: 'submitted' | 'returned' | 'marked';
          attempts: number;
          marks: string | null;
          feedback: string | null;
          branch_id: string;
          max_marks: number | null;
          title: string;
          student_name: string;
        }>(
          `SELECT sub.id, sub.state, sub.attempts, sub.marks, sub.feedback, sub.branch_id,
                  h.max_marks, h.title, s.full_name AS student_name
             FROM homework_submission sub
             JOIN homework h ON h.id = sub.homework_id
             JOIN student s ON s.id = sub.student_id
            WHERE sub.id = $${params.length} AND ${filter.sql}
              FOR UPDATE OF sub`,
          params,
        );
        const row = rows[0];
        if (!row) throw new NotFoundException('No such hand-in.');

        if (body.attempt !== undefined && body.attempt !== row.attempts) {
          throw new ConflictException(
            'A newer hand-in has arrived since this one was opened. Look at it before marking.',
          );
        }
        if (row.state === 'returned') {
          throw new ConflictException(
            'This was sent back and is waiting for the pupil to hand it in again.',
          );
        }
        if (!sendBack) {
          if (row.max_marks !== null && body.marks === undefined) {
            throw new BadRequestException(`This homework is out of ${row.max_marks}: give a mark.`);
          }
          if (row.max_marks === null && body.marks !== undefined) {
            throw new BadRequestException(
              'This homework is checked, not scored: it takes feedback and no mark.',
            );
          }
          if (row.max_marks !== null && body.marks! > row.max_marks) {
            throw new BadRequestException(`This homework is out of ${row.max_marks}.`);
          }
        }

        const state = sendBack ? 'returned' : 'marked';
        const marks = sendBack ? null : (body.marks ?? null);
        await client.query(
          `UPDATE homework_submission
              SET state = $2, marks = $3, feedback = $4, marked_by_user_id = $5, marked_at = now()
            WHERE id = $1`,
          [submissionId, state, marks, feedback, userId],
        );
        await client.query(
          `INSERT INTO homework_marking
             (tenant_id, branch_id, submission_id, attempt, action, marks, feedback,
              marked_by_user_id, client_ts, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            tenantId,
            row.branch_id,
            submissionId,
            row.attempts,
            state,
            marks,
            feedback,
            userId,
            body.clientTs,
            body.idempotencyKey,
          ],
        );

        const action = sendBack
          ? 'homework.returned'
          : row.state === 'marked'
            ? 'homework.remarked'
            : 'homework.marked';
        audit({
          action,
          entityType: 'homework_submission',
          entityId: submissionId,
          branchId: row.branch_id,
          summary: sendBack
            ? `"${row.title}" sent back to ${row.student_name} to be done again`
            : `"${row.title}" ${row.state === 'marked' ? 're-marked' : 'marked'} for ` +
              `${row.student_name}` +
              (marks !== null ? `: ${marks} out of ${row.max_marks}` : ''),
          before: { state: row.state, marks: num(row.marks), feedback: row.feedback },
          after: { state, marks, feedback, attempt: row.attempts },
        });
      });
    } catch (error) {
      if (pgCode(error).constraint === 'homework_marking_once_per_key') {
        const raced = await this.replayedMark(tenantId, userId, submissionId, body);
        if (raced) return raced;
      }
      throw translateHomework(error);
    }

    return { replayed: false, submission: await this.entry(tenantId, submissionId) };
  }

  private async replayedMark(
    tenantId: string,
    userId: string,
    submissionId: string,
    body: MarkHomework,
  ): Promise<HomeworkMarkResult | null> {
    const prior = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ submission_id: string }>(
        `SELECT submission_id FROM homework_marking
          WHERE marked_by_user_id = $1 AND idempotency_key = $2`,
        [userId, body.idempotencyKey],
      );
      return rows[0];
    });
    if (!prior) return null;
    if (prior.submission_id !== submissionId) {
      throw new ConflictException(
        'That idempotency key already marked another hand-in. A key is one mark.',
      );
    }
    return { replayed: true, submission: await this.entry(tenantId, submissionId) };
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Whether this person may see a piece of homework at all: they set it, its
   * section is in their reach, or a child in their reach sits in that section
   * or handed it in. Otherwise "no such homework", whether it exists or not.
   */
  private async visible(
    client: PoolClient,
    scope: StudentScope,
    filter: { sql: string; params: unknown[] },
    userId: string,
    homeworkId: string,
  ): Promise<void> {
    const { rows } = await client.query<{ branch_id: string; section_id: string; set_by: string }>(
      'SELECT branch_id, section_id, set_by_user_id AS set_by FROM homework WHERE id = $1',
      [homeworkId],
    );
    const h = rows[0];
    const missing = new NotFoundException('No such homework.');
    if (!h) throw missing;
    if (h.set_by === userId) return;
    if (placementWithin(scope, { branchId: h.branch_id, sectionId: h.section_id })) return;
    const params = [...filter.params, h.section_id, homeworkId];
    const { rowCount } = await client.query(
      `SELECT 1 FROM student s
        WHERE (s.section_id = $${params.length - 1}
               OR EXISTS (SELECT 1 FROM homework_submission sub
                           WHERE sub.student_id = s.id AND sub.homework_id = $${params.length}))
          AND ${filter.sql}
        LIMIT 1`,
      params,
    );
    if (!rowCount) throw missing;
  }

  /** One pupil's view of one piece, as the list has it. */
  private async item(
    tenantId: string,
    homeworkId: string,
    studentId: string,
  ): Promise<HomeworkForStudent> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DetailRow & StandingRow>(
        `SELECT ${DETAIL_COLUMNS}, ${STANDING_COLUMNS}
           FROM homework h
           ${DETAIL_JOINS}
           ${STANDING_JOINS('$2')}
          WHERE h.id = $1`,
        [homeworkId, studentId],
      );
      const [one] = await this.items(client, rows);
      if (!one) throw new NotFoundException('No such homework.');
      return one;
    });
  }

  /** One hand-in, as the marking stack has it. */
  private async entry(tenantId: string, submissionId: string): Promise<HomeworkMarkingEntry> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<EntryRow>(
        `SELECT ${ENTRY_COLUMNS} FROM homework_submission sub ${ENTRY_JOINS} WHERE sub.id = $1`,
        [submissionId],
      );
      const [one] = await this.entries(client, rows);
      if (!one) throw new NotFoundException('No such hand-in.');
      return one;
    });
  }

  private async items(
    client: PoolClient,
    rows: (DetailRow & StandingRow)[],
  ): Promise<HomeworkForStudent[]> {
    const attachments = await attachmentsOf(client, rows.map((r) => r.id));
    const files = await handInFilesOf(
      client,
      rows.map((r) => r.hand_in_id).filter((id): id is string => id !== null),
    );
    return rows.map((r) => ({
      homework: detail(r, attachments.get(r.id) ?? []),
      submission: {
        id: r.sub_id,
        state: standing(r.state, r.past_due),
        attempt: r.attempts ?? 0,
        submittedAt: iso(r.submitted_at),
        receivedAt: iso(r.received_at),
        late: r.late ?? false,
        missing: r.sub_id === null && r.past_due,
        text: r.text ?? '',
        files: r.hand_in_id ? (files.get(r.hand_in_id) ?? []) : [],
        marks: num(r.marks),
        feedback: r.feedback,
        markedByName: r.marked_by_name,
        markedAt: iso(r.marked_at),
      },
    }));
  }

  private async entries(client: PoolClient, rows: EntryRow[]): Promise<HomeworkMarkingEntry[]> {
    const files = await handInFilesOf(client, rows.map((r) => r.hand_in_id));
    return rows.map((r) => ({
      id: r.id,
      homeworkId: r.homework_id,
      studentId: r.student_id,
      studentName: r.student_name,
      state: r.state,
      attempt: r.attempts,
      submittedAt: r.submitted_at.toISOString(),
      receivedAt: r.received_at.toISOString(),
      late: r.late,
      text: r.text,
      files: files.get(r.hand_in_id) ?? [],
      marks: num(r.marks),
      feedback: r.feedback,
      returned: r.state === 'returned',
      markedByName: r.marked_by_name,
      markedAt: iso(r.marked_at),
    }));
  }

  /** Homework with its counts. `where` and `params` select which; `$n` numbering is theirs. */
  private async summaries(
    client: PoolClient,
    where: string,
    params: unknown[],
    order: string,
  ): Promise<HomeworkSetSummary[]> {
    const { rows } = await client.query<SummaryRow>(
      `SELECT ${DETAIL_COLUMNS},
              (SELECT count(*)::int FROM student r
                WHERE r.section_id = h.section_id AND r.status = 'enrolled') AS roster_count,
              st.submitted, st.marked, st.returned, st.late_count, st.in_section,
              st.oldest_unmarked, h.due_at < now() AS past_due
         FROM homework h
         ${DETAIL_JOINS}
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS submitted,
                  count(*) FILTER (WHERE sub.state IN ('marked', 'returned'))::int AS marked,
                  count(*) FILTER (WHERE sub.state = 'returned')::int AS returned,
                  count(*) FILTER (WHERE hi.late)::int AS late_count,
                  count(*) FILTER (WHERE p.section_id = h.section_id
                                     AND p.status = 'enrolled')::int AS in_section,
                  min(hi.submitted_at) FILTER (WHERE sub.state = 'submitted') AS oldest_unmarked
             FROM homework_submission sub
             JOIN homework_hand_in hi ON hi.submission_id = sub.id AND hi.attempt = sub.attempts
             JOIN student p ON p.id = sub.student_id
            WHERE sub.homework_id = h.id
         ) st ON TRUE
        WHERE ${where}
        ${order}`,
      params,
    );
    const attachments = await attachmentsOf(client, rows.map((r) => r.id));
    return rows.map((r) => ({
      homework: detail(r, attachments.get(r.id) ?? []),
      rosterCount: r.roster_count,
      submittedCount: r.submitted ?? 0,
      markedCount: r.marked ?? 0,
      returnedCount: r.returned ?? 0,
      lateCount: r.late_count ?? 0,
      missingCount: r.past_due ? Math.max(r.roster_count - (r.in_section ?? 0), 0) : 0,
      oldestUnmarkedAt: iso(r.oldest_unmarked),
    }));
  }
}

// ------------------------------------------------------------------ the SQL

/** Where one pupil stands; `sub`, `hi` and `mu` are joined by STANDING_JOINS. */
const STANDING_COLUMNS = `
  sub.id AS sub_id, sub.state, sub.attempts, sub.marks, sub.feedback, sub.marked_at,
  mu.full_name AS marked_by_name, hi.id AS hand_in_id, hi.text, hi.submitted_at,
  hi.received_at, hi.late, h.due_at < now() AS past_due`;

const STANDING_JOINS = (student: string) => `
  LEFT JOIN homework_submission sub ON sub.homework_id = h.id AND sub.student_id = ${student}
  LEFT JOIN homework_hand_in hi ON hi.submission_id = sub.id AND hi.attempt = sub.attempts
  LEFT JOIN app_user mu ON mu.id = sub.marked_by_user_id`;

const ENTRY_COLUMNS = `
  sub.id, sub.homework_id, sub.student_id, s.full_name AS student_name, sub.state,
  sub.attempts, hi.id AS hand_in_id, hi.submitted_at, hi.received_at, hi.late, hi.text,
  sub.marks, sub.feedback, mu.full_name AS marked_by_name, sub.marked_at`;

const ENTRY_JOINS = `
  JOIN student s ON s.id = sub.student_id
  JOIN homework_hand_in hi ON hi.submission_id = sub.id AND hi.attempt = sub.attempts
  LEFT JOIN app_user mu ON mu.id = sub.marked_by_user_id`;

const FILE_COLUMNS = 'f.id, f.kind, f.content_type, f.byte_size, f.file_name, f.width, f.height';

async function attachmentsOf(
  client: PoolClient,
  homeworkIds: string[],
): Promise<Map<string, HomeworkFileInfo[]>> {
  const out = new Map<string, HomeworkFileInfo[]>();
  if (!homeworkIds.length) return out;
  const { rows } = await client.query<HomeworkFileRow & { homework_id: string }>(
    `SELECT a.homework_id, ${FILE_COLUMNS}
       FROM homework_attachment a JOIN homework_file f ON f.id = a.file_id
      WHERE a.homework_id = ANY($1::uuid[])
      ORDER BY a.position`,
    [homeworkIds],
  );
  for (const row of rows) {
    const list = out.get(row.homework_id) ?? [];
    list.push(fileInfo(row));
    out.set(row.homework_id, list);
  }
  return out;
}

async function handInFilesOf(
  client: PoolClient,
  handInIds: string[],
): Promise<Map<string, HomeworkFileInfo[]>> {
  const out = new Map<string, HomeworkFileInfo[]>();
  if (!handInIds.length) return out;
  const { rows } = await client.query<HomeworkFileRow & { hand_in_id: string }>(
    `SELECT f.hand_in_id, ${FILE_COLUMNS}
       FROM homework_file f
      WHERE f.hand_in_id = ANY($1::uuid[])
      ORDER BY f.created_at, f.id`,
    [handInIds],
  );
  for (const row of rows) {
    const list = out.get(row.hand_in_id) ?? [];
    list.push(fileInfo(row));
    out.set(row.hand_in_id, list);
  }
  return out;
}

function detail(r: DetailRow, attachments: HomeworkFileInfo[]): HomeworkDetail {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    subjectId: r.subject_id,
    subjectName: r.subject_name,
    instructions: r.instructions,
    setById: r.set_by_user_id,
    setByName: r.set_by_name,
    sectionId: r.section_id,
    sectionName: r.section_name,
    setAt: r.created_at.toISOString(),
    dueAt: r.due_at.toISOString(),
    maxMarks: r.max_marks,
    attachments,
    accepts: r.accepts,
  };
}

function standing(
  state: 'submitted' | 'returned' | 'marked' | null,
  pastDue: boolean,
): HomeworkPupilState {
  if (state) return state;
  return pastDue ? 'missing' : 'not_started';
}

/**
 * Which sections a scope reaches, as SQL over `h` - the placement rule
 * (ScopeService.placementWithin) asked of many rows. Guardianship and being
 * the pupil reach a child, not a room, so they add nothing here.
 */
function sectionReach(scope: StudentScope, first: number): { sql: string; params: unknown[] } {
  if (scope.everyone) return { sql: 'TRUE', params: [] };
  return {
    sql: `(h.branch_id = ANY($${first}::uuid[]) OR h.section_id = ANY($${first + 1}::uuid[]))`,
    params: [scope.branchIds, scope.sectionIds],
  };
}

function uniqueIds(ids: string[], what: string): string[] {
  if (new Set(ids).size !== ids.length) {
    throw new BadRequestException(`The same ${what} is named twice.`);
  }
  return ids;
}

const notYourUpload = () =>
  new BadRequestException(
    'A file named is not an unused upload of yours. Upload it with POST /v1/homework/uploads ' +
      'and name the uploadId that returned.',
  );

/** Database refusals in words a teacher, a pupil or their phone can act on. */
export function translateHomework(error: unknown): unknown {
  const { code, constraint } = pgCode(error);
  if (code === '23514' || code === '23503' || code === '23505') {
    switch (constraint) {
      case 'homework_marks_out_of':
        return new BadRequestException('That mark is more than the homework is out of.');
      case 'homework_marks_unscored':
        return new BadRequestException(
          'This homework is checked, not scored: it takes feedback and no mark.',
        );
      case 'homework_file_attached_once':
        return new ConflictException('That file is already part of other homework.');
      case 'homework_file_uploader_hands_in':
      case 'homework_attachment_is_setters':
        return notYourUpload();
      case 'homework_subject_on_its_campus':
        return new BadRequestException('That subject is not taught at this campus.');
      case 'homework_due_after_set':
        return new BadRequestException('The due time is before the homework was set.');
      case 'homework_submission_state_shape':
      case 'homework_marking_returned_has_note':
        return new BadRequestException('Sending work back needs a note and has no mark.');
      default:
        return code === '23505'
          ? new ConflictException('That was already done.')
          : new BadRequestException('That homework request is not valid.');
    }
  }
  return error;
}
