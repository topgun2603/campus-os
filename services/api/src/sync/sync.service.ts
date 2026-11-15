import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import type { StudentScope } from '../authz/scope.service';
import { ChatService, CHANNEL_NAME_FOR } from '../chat/chat.service';
import { decodeCursor as decodeChatCursor, encodeCursor as encodeChatCursor, LAST_ID } from '../chat/change-cursor';
import { audienceSql, EventsService } from '../events/events.service';
import { gradeOf, percentageOf } from '../exams/grading';
import type { Band } from '../exams/grading';
import {
  decodeCursor,
  decodeWrappedCursor,
  encodeCursor,
  encodeWrappedCursor,
  startOfFeed,
} from './sync-cursor';
import type { SyncCursor } from './sync-cursor';
import { DEFAULT_SYNC_LIMIT } from './sync.dto';
import type {
  AttendanceMarkSyncChange,
  AttendanceMarkSyncPage,
  ChatChannelSyncChange,
  ChatChannelSyncPage,
  ChatMessageSyncPage,
  ContentItemSyncChange,
  ContentItemSyncPage,
  ContentProgressSyncChange,
  ContentProgressSyncPage,
  ExamResultSyncChange,
  ExamResultSyncPage,
  TimetableEntrySyncChange,
  TimetableEntrySyncPage,
  ClassSyncChange,
  ClassSyncPage,
  SchoolEventSyncChange,
  SchoolEventSyncPage,
  SectionSyncChange,
  SectionSyncPage,
  StudentSyncChange,
  StudentSyncPage,
  SyncQuery,
} from './sync.dto';

/**
 * Bumped when a feed's row shape changes, so every phone starts over rather
 * than holding rows in a shape the server no longer sends.
 */
const FEED_VERSION = 1;

/** The student columns a field mask can withhold, and the keys they go out as. */
const MASKABLE: Record<string, string> = {
  medical_notes: 'medicalNotes',
  counsellor_notes: 'counsellorNotes',
};

/** Timestamps inside a row, rewritten from Postgres's JSON form to ISO 8601 in UTC. */
const TIMESTAMPS = ['updatedAt', 'photoUpdatedAt', 'publishedAt', 'completedAt', 'archivedAt'];

/** One change as the feed query returns it. */
interface FeedRow {
  op: 'upsert' | 'delete' | 'evict';
  id: string | null;
  student_id: string | null;
  xid: string;
  seq: string;
  k: string;
  row: Record<string, unknown> | null;
}

/** Where a page starts, and what bounds it. */
interface Position extends SyncCursor {
  /** Nothing at or past this transaction is sent yet. See 0041. */
  readonly watermark: string;
  /** One more than the page, to learn whether there is more. */
  readonly limit: number;
}

/** What a feed is, for one caller: who they reach, and the query that reads it. */
interface Feed {
  readonly fingerprint: string;
  /**
   * Whether any of its changes come from sync_tombstone. Such a feed cannot
   * carry on from a cursor older than the school's prune horizon (0087): it
   * starts over instead.
   */
  readonly tombstones: boolean;
  readonly build: (at: Position) => { sql: string; params: unknown[] };
}

/** A seat as the chat feeds fingerprint it. */
interface ChatSeats {
  seats: { channel_id: string; member_role: string; left: boolean; during: string }[];
  moderated: string[];
}

interface Page<C> {
  reset: boolean;
  next: string;
  hasMore: boolean;
  changes: C[];
}

/**
 * Parameters numbered after the reach filter's own, which always come first
 * so the numbering studentFilter generated stays correct.
 */
class Params {
  readonly values: unknown[];
  constructor(initial: readonly unknown[]) {
    this.values = [...initial];
  }
  add(value: unknown, cast = ''): string {
    this.values.push(value);
    return `$${this.values.length}${cast}`;
  }
}

/**
 * The cursor predicate: strictly after the position, and before the
 * watermark. The first comparison is the one the (tenant_id, sync_xid,
 * sync_seq) index can serve; the second breaks ties by row id, which only
 * matters where one change fans out into several rows.
 */
function after(p: { x: string; s: string; i: string; w: string }, xid: string, seq: string, key: string): string {
  return (
    `(${xid}, ${seq}) >= (${p.x}, ${p.s}) AND (${xid}, ${seq}, ${key}) > (${p.x}, ${p.s}, ${p.i}) ` +
    `AND ${xid} < ${p.w}`
  );
}

/** The cursor's parameters. Postgres refuses a parameter a query never uses. */
function positionParams(params: Params, at: Position) {
  return {
    x: params.add(at.xid, '::xid8'),
    s: params.add(at.seq, '::bigint'),
    i: params.add(at.id, '::uuid'),
    w: params.add(at.watermark, '::xid8'),
  };
}

/** The same, and the baseline, for a feed that reads tombstones. */
function eventParams(params: Params, at: Position) {
  return { ...positionParams(params, at), b: params.add(at.baseline, '::xid8') };
}

const STUDENT_ROW = (s: string) => `jsonb_build_object(
  'id', ${s}.id, 'branchId', ${s}.branch_id, 'sectionId', ${s}.section_id,
  'admissionNo', ${s}.admission_no, 'fullName', ${s}.full_name,
  'dateOfBirth', ${s}.date_of_birth, 'gender', ${s}.gender, 'status', ${s}.status,
  'photoUpdatedAt', ${s}.photo_updated_at,
  'medicalNotes', ${s}.medical_notes, 'counsellorNotes', ${s}.counsellor_notes,
  'updatedAt', ${s}.updated_at)`;

const MARK_ROW = (m: string) => `jsonb_build_object(
  'id', ${m}.id, 'studentId', ${m}.student_id, 'attendanceDate', ${m}.attendance_date,
  'periodId', ${m}.period_id, 'state', ${m}.state, 'source', ${m}.source, 'note', ${m}.note,
  'updatedAt', ${m}.updated_at)`;

/**
 * Tombstones of one feed table, shaped so studentFilter can be asked about
 * them: `id` is the student the row was about, and branch_id and section_id
 * are where that student was. The reach rule is the roster's own, asked of the
 * place the row used to be.
 *
 * `user_id` is the student's login (0044), for a pupil's own-record reach. It
 * is the login now, not when the row went: a pupil reaches their record
 * wherever it sits, and a record that is gone, or no longer theirs, is a
 * change to their fingerprint, which starts the table over anyway.
 */
const TOMBSTONES = (
  table: 'student' | 'attendance_mark' | 'exam_mark' | 'content_progress',
  reason?: 'moved',
) =>
  `(SELECT t.*, t.student_id AS id,
           (SELECT st.user_id FROM student st WHERE st.id = t.student_id) AS user_id
      FROM sync_tombstone t
     WHERE t.table_name = '${table}'${reason ? ` AND t.reason = '${reason}'` : ''})`;

/** A reach filter for one alias, as ScopeService.studentFilter returns it. */
type Filter = (alias: string) => { sql: string; params: unknown[] };
type EventAt = ReturnType<typeof eventParams>;

/*
 * The three ways a row held because of a child changes without its own row
 * changing, shared by every feed of rows that belong to a child (attendance,
 * results, lesson progress). Each selects (op, id, student_id, xid, seq, k,
 * row) to be UNIONed into the feed.
 */

/** Rows deleted, sent to whoever reached the child where they were. */
const ROW_DELETES = (p: EventAt, filter: Filter, table: 'attendance_mark' | 'exam_mark' | 'content_progress') => `
  SELECT 'delete', ts.row_id, ts.student_id, ts.sync_xid, ts.sync_seq, ts.row_id, NULL::jsonb
    FROM ${TOMBSTONES(table)} ts
   WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
     AND ts.sync_xid >= ${p.b}
     AND ${filter('ts').sql}`;

/** A child who left reach, by moving or by being deleted: every row held for them goes. */
const EVICTIONS = (p: EventAt, filter: Filter) => `
  SELECT 'evict', NULL::uuid, ts.row_id, ts.sync_xid, ts.sync_seq, ts.row_id, NULL::jsonb
    FROM ${TOMBSTONES('student')} ts
   WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
     AND ts.sync_xid >= ${p.b}
     AND ${filter('ts').sql}
     AND NOT EXISTS (SELECT 1 FROM student s WHERE s.id = ts.row_id AND ${filter('s').sql})`;

/**
 * A child who moved into reach brings their rows, which did not change
 * either, at the position of the move. `rows.join` joins them to the child
 * `s`; `rows.id` and `rows.row` are the row's id and its JSON.
 */
const MOVED_IN = (p: EventAt, filter: Filter, rows: { join: string; id: string; row: string }) => `
  SELECT 'upsert', ${rows.id}, s.id, ts.sync_xid, ts.sync_seq, ${rows.id}, ${rows.row}
    FROM ${TOMBSTONES('student', 'moved')} ts
    JOIN student s ON s.id = ts.row_id
    ${rows.join}
   WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', rows.id)}
     AND ts.sync_xid >= ${p.b}
     AND ${filter('s').sql}
     AND NOT coalesce(${filter('ts').sql}, false)`;

/** A published result, before its grade is worked out (MarksService.results' columns). */
const RESULT_ROW = `jsonb_build_object(
  'id', m.id, 'studentId', m.student_id, 'examId', e.id, 'examName', e.name,
  'academicYear', e.academic_year, 'subjectId', p.subject_id, 'subjectName', sub.name,
  'marks', m.marks_awarded, 'absent', m.absent, 'totalMarks', p.total_marks, 'remark', m.remark,
  'signedOffBy', ms.signed_off_by_label, 'publishedAt', ms.published_at,
  'bands', g.bands)`;

/** What RESULT_ROW reads beside the mark `m` and its sheet `ms`. */
const RESULT_JOINS = `
  JOIN exam_paper p ON p.id = m.paper_id
  JOIN exam e ON e.id = p.exam_id
  JOIN subject sub ON sub.id = p.subject_id
  -- The scale pinned at publication, not the one in force today.
  LEFT JOIN grading_scale g ON g.id = ms.grading_scale_id`;

const PROGRESS_ROW = (c: string) => `jsonb_build_object(
  'id', ${c}.id, 'studentId', ${c}.student_id, 'contentItemId', ${c}.content_item_id,
  'furthestPositionMs', ${c}.furthest_position_ms, 'watchedMs', ${c}.watched_ms,
  'completedAt', ${c}.completed_at, 'scorePercent', ${c}.score_percent,
  'attempts', ${c}.attempts, 'updatedAt', ${c}.updated_at)`;

/**
 * The change feed: per table, the rows changed since a cursor, narrowed
 * exactly as the console's reads are. ADR 0011; S3-MOB-03.
 *
 * WHAT A PHONE MAY HOLD is what the console would show the same person, and
 * this file adds no rule of its own: row level security bounds every query to
 * the school, ScopeService.studentFilter bounds it to the students the
 * person reaches, the field mask is the roster's, and the module permission
 * is the guard's, declared on each route.
 *
 * THE CURSOR is (writing transaction, change sequence, row id), held back at
 * the snapshot's xmin so that a transaction committing late can never land
 * behind it. 0041 has the argument.
 *
 * LEAVING REACH is the hard part, and it happens three ways.
 *
 *   The row is deleted. A trigger writes a tombstone recording where the row
 *   was, and the feed sends `delete` to whoever reached that place.
 *
 *   The row moves: a child changes section. The child's own row changed, so
 *   the new teacher is sent it; the old teacher is not, because it is no longer
 *   theirs - so a trigger writes a `moved` tombstone with the old place, and
 *   the feed sends `delete` to whoever reached the old place and does not
 *   reach the child now. Their attendance did not change at all, so it would
 *   never appear in a feed of changes: the attendance feed sends the old
 *   teacher `evict` for the child, and sends the new one the child's marks at
 *   the position of the move.
 *
 *   The person's reach changes and no row does: a teacher is given another
 *   section, a grant is narrowed, a parent is unlinked from a child, a field
 *   mask is tightened. Nothing was written to any synced row, so there is
 *   nothing to send - but the person's REACH FINGERPRINT has changed. Each
 *   feed hashes the inputs to its reach (the grants' branches and sections,
 *   the children, the mask; for sections and classes, the set reached), and
 *   the cursor carries the hash it was issued under. A cursor whose hash no
 *   longer matches starts the table over with `reset: true`: the phone marks
 *   what it holds as stale, receives everything it may now hold, and deletes
 *   what was not sent again. Coarse - one changed grant re-sends the table -
 *   and correct, which per-row bookkeeping of every grant change would not
 *   reliably be. Grants change rarely; rows change all day.
 *
 * A module permission withdrawn outright is not a fingerprint: the guard
 * refuses the route with 403, and the client's rule is that a 403 from a feed
 * drops that table.
 */
@Injectable()
export class SyncService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly permissions: PermissionService,
    private readonly chat: ChatService,
    private readonly events: EventsService,
  ) {}

  // ---------------------------------------------------------------- students

  async students(tenantId: string, userId: string, query: SyncQuery): Promise<StudentSyncPage> {
    const [reach, access] = await Promise.all([
      this.scope.studentScope(tenantId, userId),
      this.permissions.accessTo({ tenantId, userId, module: 'student_records' }),
    ]);
    // Defensive, as on the roster: no access read means everything withheld.
    const denied = [...(access?.deniedFields ?? Object.keys(MASKABLE))].sort();
    const withheld = denied.map((column) => MASKABLE[column]).filter(Boolean) as string[];

    return this.pull<StudentSyncChange>(
      tenantId,
      query,
      async (client) => ({
        fingerprint: await this.studentFingerprint(client, 'students', reach, userId, denied),
        tombstones: true,
        build: (at) => {
          const filter = (alias: string) => this.scope.studentFilter(reach, userId, alias);
          const params = new Params(filter('s').params);
          const p = eventParams(params, at);
          const limit = params.add(at.limit);
          return {
            params: params.values,
            sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                    SELECT 'upsert' AS op, s.id, s.id AS student_id, s.sync_xid AS xid,
                           s.sync_seq AS seq, s.id AS k, ${STUDENT_ROW('s')} AS row
                      FROM student s
                     WHERE ${after(p, 's.sync_xid', 's.sync_seq', 's.id')}
                       AND ${filter('s').sql}
                    UNION ALL
                    -- Deleted, or moved out of reach: sent to whoever reached
                    -- where the child was, unless they still reach the child.
                    SELECT 'delete', ts.row_id, ts.row_id, ts.sync_xid, ts.sync_seq, ts.row_id, NULL
                      FROM ${TOMBSTONES('student')} ts
                     WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                       AND ts.sync_xid >= ${p.b}
                       AND ${filter('ts').sql}
                       AND NOT EXISTS (
                         SELECT 1 FROM student s WHERE s.id = ts.row_id AND ${filter('s').sql}
                       )
                  ) feed
                  ORDER BY feed.xid, feed.seq, feed.k
                  LIMIT ${limit}`,
          };
        },
      }),
      (row) => {
        if (row.op !== 'upsert') return { op: 'delete', id: row.id! };
        const data = present(row.row!);
        for (const key of withheld) delete data[key];
        return { op: 'upsert', id: row.id!, row: data as unknown as StudentSyncChange['row'] };
      },
    );
  }

  // ------------------------------------------------------- attendance marks

  async attendanceMarks(
    tenantId: string,
    userId: string,
    query: SyncQuery,
  ): Promise<AttendanceMarkSyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);

    return this.pull<AttendanceMarkSyncChange>(
      tenantId,
      query,
      async (client) => ({
        fingerprint: await this.studentFingerprint(client, 'attendance-marks', reach, userId, []),
        tombstones: true,
        build: (at) => {
          const filter = (alias: string) => this.scope.studentFilter(reach, userId, alias);
          const params = new Params(filter('s').params);
          const p = eventParams(params, at);
          const limit = params.add(at.limit);
          return {
            params: params.values,
            sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                    -- Marks that changed, for children in reach.
                    SELECT 'upsert' AS op, m.id, m.student_id, m.sync_xid AS xid,
                           m.sync_seq AS seq, m.id AS k, ${MARK_ROW('m')} AS row
                      FROM attendance_mark m
                      JOIN student s ON s.id = m.student_id
                     WHERE ${after(p, 'm.sync_xid', 'm.sync_seq', 'm.id')}
                       AND ${filter('s').sql}
                    UNION ALL ${ROW_DELETES(p, filter, 'attendance_mark')}
                    UNION ALL ${EVICTIONS(p, filter)}
                    UNION ALL ${MOVED_IN(p, filter, {
                      join: 'JOIN attendance_mark m ON m.student_id = s.id',
                      id: 'm.id',
                      row: MARK_ROW('m'),
                    })}
                  ) feed
                  ORDER BY feed.xid, feed.seq, feed.k
                  LIMIT ${limit}`,
          };
        },
      }),
      (row) => {
        if (row.op === 'evict') return { op: 'evict', studentId: row.student_id! };
        if (row.op === 'delete') return { op: 'delete', id: row.id!, studentId: row.student_id! };
        return {
          op: 'upsert',
          id: row.id!,
          studentId: row.student_id!,
          row: present(row.row!) as unknown as AttendanceMarkSyncChange['row'],
        };
      },
    );
  }

  // ------------------------------------------------------ sections, classes

  /**
   * The sections this person reaches a child in, as GET /v1/classes offers
   * them: a section is theirs to hold when an enrolled child they reach sits
   * in it. The set is small, so it is the fingerprint itself, and any change
   * to it - a child moving into an empty room, a section dissolved - starts
   * the table over.
   */
  async sections(tenantId: string, userId: string, query: SyncQuery): Promise<SectionSyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.pull<SectionSyncChange>(
      tenantId,
      query,
      async (client) => {
        const ids = await this.reachedSections(client, reach, userId, 'sec.id');
        return {
          fingerprint: fingerprint('sections', ids),
          tombstones: false,
          build: (at) => {
            const params = new Params([]);
            const reached = params.add(ids, '::uuid[]');
            const p = positionParams(params, at);
            const limit = params.add(at.limit);
            return {
              params: params.values,
              sql: `SELECT 'upsert' AS op, sec.id, NULL AS student_id, sec.sync_xid::text AS xid,
                           sec.sync_seq::text AS seq, sec.id AS k,
                           jsonb_build_object(
                             'id', sec.id, 'classId', sec.class_id, 'name', sec.name,
                             'room', sec.room, 'capacity', sec.capacity,
                             'classTeacherId', sec.class_teacher_id, 'active', sec.active,
                             'updatedAt', sec.updated_at) AS row
                      FROM section sec
                     WHERE sec.id = ANY(${reached})
                       AND ${after(p, 'sec.sync_xid', 'sec.sync_seq', 'sec.id')}
                     ORDER BY sec.sync_xid, sec.sync_seq, sec.id
                     LIMIT ${limit}`,
            };
          },
        };
      },
      (row) => ({ op: 'upsert', id: row.id!, row: present(row.row!) as unknown as SectionSyncChange['row'] }),
    );
  }

  /** The classes of the sections above, by the same rule. */
  async classes(tenantId: string, userId: string, query: SyncQuery): Promise<ClassSyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.pull<ClassSyncChange>(
      tenantId,
      query,
      async (client) => {
        const ids = await this.reachedSections(client, reach, userId, 'sec.class_id');
        return {
          fingerprint: fingerprint('classes', ids),
          tombstones: false,
          build: (at) => {
            const params = new Params([]);
            const reached = params.add(ids, '::uuid[]');
            const p = positionParams(params, at);
            const limit = params.add(at.limit);
            return {
              params: params.values,
              sql: `SELECT 'upsert' AS op, c.id, NULL AS student_id, c.sync_xid::text AS xid,
                           c.sync_seq::text AS seq, c.id AS k,
                           jsonb_build_object(
                             'id', c.id, 'branchId', c.branch_id, 'academicYear', c.academic_year,
                             'name', c.name, 'ordinal', c.ordinal, 'active', c.active,
                             'updatedAt', c.updated_at) AS row
                      FROM class c
                     WHERE c.id = ANY(${reached})
                       AND ${after(p, 'c.sync_xid', 'c.sync_seq', 'c.id')}
                     ORDER BY c.sync_xid, c.sync_seq, c.id
                     LIMIT ${limit}`,
            };
          },
        };
      },
      (row) => ({ op: 'upsert', id: row.id!, row: present(row.row!) as unknown as ClassSyncChange['row'] }),
    );
  }

  // --------------------------------------------------------- timetable (13)

  /**
   * The lessons of the sections this person holds (the sections feed's own
   * rule: an enrolled child they reach sits there) and the lessons they teach
   * wherever they are - the week a parent, a pupil and a teacher each see. The
   * console's grid reads the whole campus under the same module; this is a
   * part of it, never more.
   *
   * A lesson leaves by being deleted (a re-solved week replaces the old one),
   * by moving section, or by being handed to another teacher: a tombstone
   * records the section and the teacher it had (0086), and is sent to whoever
   * held it there and does not hold it now. A change in the sections held
   * starts the table over, as for sections.
   */
  async timetableEntries(
    tenantId: string,
    userId: string,
    query: SyncQuery,
  ): Promise<TimetableEntrySyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.pull<TimetableEntrySyncChange>(
      tenantId,
      query,
      async (client) => {
        const sections = await this.reachedSections(client, reach, userId, 'sec.id');
        const { rows: staff } = await client.query<{ id: string }>(
          'SELECT id FROM staff WHERE user_id = $1 ORDER BY id',
          [userId],
        );
        const staffIds = staff.map((r) => r.id);
        return {
          fingerprint: fingerprint('timetable-entries', { sections, staffIds }),
          tombstones: true,
          build: (at) => {
            const params = new Params([]);
            const held = params.add(sections, '::uuid[]');
            const mine = params.add(staffIds, '::uuid[]');
            const me = params.add(userId, '::uuid');
            const p = eventParams(params, at);
            const limit = params.add(at.limit);
            const reaches = (e: string) =>
              `(${e}.section_id = ANY(${held}) OR ${e}.teacher_staff_id = ANY(${mine}))`;
            return {
              params: params.values,
              sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                      SELECT 'upsert' AS op, e.id, NULL::uuid AS student_id, e.sync_xid AS xid,
                             e.sync_seq AS seq, e.id AS k,
                             jsonb_build_object(
                               'id', e.id, 'branchId', e.branch_id, 'sectionId', e.section_id,
                               'periodId', e.period_id, 'dayOfWeek', e.day_of_week,
                               'subjectId', e.subject_id, 'teacherStaffId', e.teacher_staff_id,
                               'room', e.room, 'updatedAt', e.updated_at) AS row
                        FROM timetable_entry e
                       WHERE ${after(p, 'e.sync_xid', 'e.sync_seq', 'e.id')}
                         AND ${reaches('e')}
                      UNION ALL
                      SELECT 'delete', ts.row_id, NULL::uuid, ts.sync_xid, ts.sync_seq, ts.row_id, NULL::jsonb
                        FROM sync_tombstone ts
                       WHERE ts.table_name = 'timetable_entry'
                         AND ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                         AND ts.sync_xid >= ${p.b}
                         AND (ts.section_id = ANY(${held}) OR ts.staff_user_id = ${me})
                         AND NOT EXISTS (
                           SELECT 1 FROM timetable_entry e WHERE e.id = ts.row_id AND ${reaches('e')}
                         )
                    ) feed
                    ORDER BY feed.xid, feed.seq, feed.k
                    LIMIT ${limit}`,
            };
          },
        };
      },
      (row) =>
        row.op === 'upsert'
          ? {
              op: 'upsert',
              id: row.id!,
              row: present(row.row!) as unknown as TimetableEntrySyncChange['row'],
            }
          : { op: 'delete', id: row.id! },
    );
  }

  // ------------------------------------------------------ exam results (13)

  /**
   * A child's published results, as GET /v1/exams/results reads them: a mark
   * whose sheet is published, for a child this person reaches under
   * exams_grading. Nothing unpublished is ever sent.
   *
   * Publishing writes the sheet, not the marks, so a sheet that changed sends
   * all its marks at the sheet's own position: as upserts when it is
   * published, as removals when it has been reopened. A mark deleted, and a
   * child leaving or entering reach, go as they do for attendance.
   *
   * The exam's and subject's names are read with the mark; a rename reaches
   * the phone with the next change to the result or the next restart.
   */
  async examResults(tenantId: string, userId: string, query: SyncQuery): Promise<ExamResultSyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.pull<ExamResultSyncChange>(
      tenantId,
      query,
      async (client) => ({
        fingerprint: await this.studentFingerprint(client, 'exam-results', reach, userId, []),
        tombstones: true,
        build: (at) => {
          const filter: Filter = (alias) => this.scope.studentFilter(reach, userId, alias);
          const params = new Params(filter('s').params);
          const p = eventParams(params, at);
          const limit = params.add(at.limit);
          return {
            params: params.values,
            sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                    -- A mark that changed on a published sheet.
                    SELECT 'upsert' AS op, m.id, m.student_id, m.sync_xid AS xid,
                           m.sync_seq AS seq, m.id AS k, ${RESULT_ROW} AS row
                      FROM exam_mark m
                      JOIN exam_mark_sheet ms ON ms.paper_id = m.paper_id
                      JOIN student s ON s.id = m.student_id
                      ${RESULT_JOINS}
                     WHERE ${after(p, 'm.sync_xid', 'm.sync_seq', 'm.id')}
                       AND ms.status = 'published'
                       AND ${filter('s').sql}
                    UNION ALL
                    -- A sheet published: every mark on it, at the sheet's position.
                    SELECT 'upsert', m.id, m.student_id, ms.sync_xid, ms.sync_seq, m.id, ${RESULT_ROW}
                      FROM exam_mark_sheet ms
                      JOIN exam_mark m ON m.paper_id = ms.paper_id
                      JOIN student s ON s.id = m.student_id
                      ${RESULT_JOINS}
                     WHERE ${after(p, 'ms.sync_xid', 'ms.sync_seq', 'm.id')}
                       AND ms.status = 'published'
                       AND ${filter('s').sql}
                    UNION ALL
                    -- A sheet reopened after sign-off: its marks are not results any more.
                    SELECT 'delete', m.id, m.student_id, ms.sync_xid, ms.sync_seq, m.id, NULL::jsonb
                      FROM exam_mark_sheet ms
                      JOIN exam_mark m ON m.paper_id = ms.paper_id
                      JOIN student s ON s.id = m.student_id
                     WHERE ${after(p, 'ms.sync_xid', 'ms.sync_seq', 'm.id')}
                       AND ms.status <> 'published'
                       AND ms.reopened_at IS NOT NULL
                       AND ${filter('s').sql}
                    UNION ALL ${ROW_DELETES(p, filter, 'exam_mark')}
                    UNION ALL ${EVICTIONS(p, filter)}
                    UNION ALL ${MOVED_IN(p, filter, {
                      join: `JOIN exam_mark m ON m.student_id = s.id
                             JOIN exam_mark_sheet ms
                               ON ms.paper_id = m.paper_id AND ms.status = 'published'
                             ${RESULT_JOINS}`,
                      id: 'm.id',
                      row: RESULT_ROW,
                    })}
                  ) feed
                  ORDER BY feed.xid, feed.seq, feed.k
                  LIMIT ${limit}`,
          };
        },
      }),
      (row) => {
        if (row.op === 'evict') return { op: 'evict', studentId: row.student_id! };
        if (row.op === 'delete') return { op: 'delete', id: row.id!, studentId: row.student_id! };
        return { op: 'upsert', id: row.id!, studentId: row.student_id!, row: result(row.row!) };
      },
    );
  }

  // -------------------------------------------------------------- chat (13)

  /**
   * The conversations this person has a seat in, live or ended, and those
   * they moderate - the set chat's own catch-up reads messages from. The set
   * and each seat's standing are the fingerprint: a seat given, ended or
   * changed starts the table over, so a conversation somebody was taken out
   * of leaves the phone. The rows are the conversations' own (name, topic,
   * status); the per-seat arrangement and unread counts stay live, on
   * GET /v1/chat/channels.
   */
  async chatChannels(tenantId: string, userId: string, query: SyncQuery): Promise<ChatChannelSyncPage> {
    return this.pull<ChatChannelSyncChange>(
      tenantId,
      query,
      async (client) => {
        const seats = await this.chatSeats(client, userId);
        const ids = [
          ...new Set([...seats.seats.map((s) => s.channel_id), ...seats.moderated]),
        ].sort();
        return {
          fingerprint: fingerprint('chat-channels', seats),
          tombstones: false,
          build: (at) => {
            const params = new Params([]);
            const held = params.add(ids, '::uuid[]');
            const me = params.add(userId, '::uuid');
            const p = positionParams(params, at);
            const limit = params.add(at.limit);
            return {
              params: params.values,
              sql: `SELECT 'upsert' AS op, c.id, NULL AS student_id, c.sync_xid::text AS xid,
                           c.sync_seq::text AS seq, c.id AS k,
                           jsonb_build_object(
                             'id', c.id, 'branchId', c.branch_id, 'kind', c.kind,
                             'sectionId', c.section_id, 'audience', c.audience,
                             'name', ${CHANNEL_NAME_FOR(me)},
                             'topic', c.topic, 'status', c.status,
                             'moderatorUserId', c.moderator_user_id,
                             'memberRole', m.member_role,
                             'left', coalesce(m.left_at IS NOT NULL, false),
                             'archivedAt', c.archived_at, 'updatedAt', c.updated_at) AS row
                      FROM chat_channel c
                      LEFT JOIN chat_channel_member m ON m.channel_id = c.id AND m.user_id = ${me}
                     WHERE c.id = ANY(${held})
                       AND ${after(p, 'c.sync_xid', 'c.sync_seq', 'c.id')}
                     ORDER BY c.sync_xid, c.sync_seq, c.id
                     LIMIT ${limit}`,
            };
          },
        };
      },
      (row) => ({
        op: 'upsert',
        id: row.id!,
        row: present(row.row!) as unknown as ChatChannelSyncChange['row'],
      }),
    );
  }

  /**
   * Messages, through chat's own catch-up (ChatService.changes, 0059) rather
   * than a second reading of them: the same seats, the same seat windows
   * (0056), the same quiet-hours holds and their release, the same withdrawn
   * mask. A withdrawn message comes back as itself with `withdrawn: true` and
   * no body or files - the tombstone - and replaces what the phone held.
   *
   * The cursor is chat's, carried inside one of these with a fingerprint of
   * the seats and of what this person's standing withholds. Without one, or
   * when either has changed, the feed starts over from the first message,
   * with the release clock set to now: anything still held is released into
   * the feed when its morning comes, as for a cursor that was already there.
   *
   * Nothing here is in sync_tombstone, so pruning (0087) does not touch it.
   */
  async chatMessages(tenantId: string, userId: string, query: SyncQuery): Promise<ChatMessageSyncPage> {
    const given = query.since ? decodeWrappedCursor(query.since) : null;
    if (given) decodeChatCursor(given.inner);
    // Chat's catch-up pages up to 500.
    const limit = Math.min(query.limit ?? DEFAULT_SYNC_LIMIT, 500);

    // Without a cursor, chat answers with its cursor for now and what this
    // person's standing withholds: one clock read, no messages.
    const now = await this.chat.changes(tenantId, userId, {});
    const seats = await this.db.withTenant(tenantId, (client) => this.chatSeats(client, userId));
    const print = fingerprint('chat-messages', { seats, withheld: now.withheldFields });

    const reset = !given || given.fingerprint !== print;
    const inner = reset
      ? encodeChatCursor({ x: '0', s: '0', r: decodeChatCursor(now.cursor).r, ri: LAST_ID })
      : given.inner;

    const page = await this.chat.changes(tenantId, userId, { since: inner, limit });
    return {
      reset,
      next: encodeWrappedCursor({ fingerprint: print, inner: page.cursor }),
      hasMore: page.more,
      changes: page.messages.map((message) => ({ op: 'upsert', id: message.id, row: message })),
    };
  }

  // ----------------------------------------------------------- library (13)

  /**
   * The content library as GET /v1/library lists it: this school's items at
   * the campuses this person's smart_lms grants reach, plus the school-wide
   * ones; approved only, unless they hold W and so see the review queue. A
   * change to either input starts the table over.
   *
   * An item leaves by being deleted, moved to a campus this person does not
   * reach, or taken out of approval: the tombstone records its old campus
   * (0086), and the removal goes to whoever reached that and cannot read the
   * item now.
   */
  async contentItems(tenantId: string, userId: string, query: SyncQuery): Promise<ContentItemSyncPage> {
    const [reach, access] = await Promise.all([
      this.scope.branchReach(tenantId, userId),
      this.permissions.accessTo({ tenantId, userId, module: 'smart_lms' }),
    ]);
    // As the library: W or better sees the review queue. No access read is a
    // grant that ended a moment ago - the narrowest answer.
    const unapproved = access?.level === 'W' || access?.level === 'A';
    const branchIds = [...reach.branchIds].sort();

    return this.pull<ContentItemSyncChange>(
      tenantId,
      query,
      () =>
        Promise.resolve({
          fingerprint: fingerprint('content-items', { everyone: reach.everyone, branchIds, unapproved }),
          tombstones: true,
          build: (at) => {
            const params = new Params([]);
            // Added only when the query uses it: Postgres refuses a parameter it never reads.
            const campuses =
              !reach.everyone && branchIds.length ? params.add(branchIds, '::uuid[]') : '';
            const p = eventParams(params, at);
            const limit = params.add(at.limit);
            const place = (alias: string) =>
              reach.everyone
                ? 'TRUE'
                : branchIds.length
                  ? `(${alias}.branch_id IS NULL OR ${alias}.branch_id = ANY(${campuses}))`
                  : 'FALSE';
            const readable = (alias: string) =>
              `${place(alias)}${unapproved ? '' : ` AND ${alias}.school_review_state = 'approved'`}`;
            return {
              params: params.values,
              sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                      SELECT 'upsert' AS op, ci.id, NULL::uuid AS student_id, ci.sync_xid AS xid,
                             ci.sync_seq AS seq, ci.id AS k,
                             jsonb_build_object(
                               'id', ci.id, 'branchId', ci.branch_id, 'kind', ci.kind,
                               'title', ci.title, 'description', ci.description,
                               'classId', ci.class_id, 'subjectId', ci.subject_id,
                               'origin', ci.origin, 'language', ci.language,
                               'visibility', ci.visibility, 'durationSeconds', ci.duration_seconds,
                               'reviewState', ci.school_review_state,
                               'updatedAt', ci.updated_at) AS row
                        FROM content_item ci
                       WHERE ${after(p, 'ci.sync_xid', 'ci.sync_seq', 'ci.id')}
                         AND ${readable('ci')}
                      UNION ALL
                      SELECT 'delete', ts.row_id, NULL::uuid, ts.sync_xid, ts.sync_seq, ts.row_id,
                             NULL::jsonb
                        FROM sync_tombstone ts
                       WHERE ts.table_name = 'content_item'
                         AND ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                         AND ts.sync_xid >= ${p.b}
                         AND ${place('ts')}
                         AND NOT EXISTS (
                           SELECT 1 FROM content_item ci WHERE ci.id = ts.row_id AND ${readable('ci')}
                         )
                    ) feed
                    ORDER BY feed.xid, feed.seq, feed.k
                    LIMIT ${limit}`,
            };
          },
        }),
      (row) =>
        row.op === 'upsert'
          ? {
              op: 'upsert',
              id: row.id!,
              row: present(row.row!) as unknown as ContentItemSyncChange['row'],
            }
          : { op: 'delete', id: row.id! },
    );
  }

  // ------------------------------------------------------------ events (S4-API-04)

  /**
   * Published school events for the audiences this person reaches: the campus
   * a child is enrolled at, their class and their section, or - for staff -
   * whatever their grants cover (EventsService.reach, the rule GET /v1/events
   * reads by). Drafts and cancelled events are never in the feed.
   *
   * An event leaves by being cancelled, or by being moved to an audience this
   * person does not reach: the tombstone records its old campus, class and
   * section (0123), and the removal goes to whoever reached that and cannot
   * read the event now. A change in what the person reaches starts the table
   * over, as for sections.
   */
  async schoolEvents(tenantId: string, userId: string, query: SyncQuery): Promise<SchoolEventSyncPage> {
    const reach = await this.events.reach(tenantId, userId);
    return this.pull<SchoolEventSyncChange>(
      tenantId,
      query,
      () =>
        Promise.resolve({
          fingerprint: fingerprint('school-events', reach),
          tombstones: true,
          build: (at) => {
            const params = new Params([]);
            const add = (value: unknown, cast: string) => params.add(value, cast);
            const p = eventParams(params, at);
            const limit = params.add(at.limit);
            const live = `${audienceSql(reach, 'e', add)} AND e.status = 'published'`;
            const was = audienceSql(reach, 'ts', add);
            return {
              params: params.values,
              sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                      SELECT 'upsert' AS op, e.id, NULL::uuid AS student_id, e.sync_xid AS xid,
                             e.sync_seq AS seq, e.id AS k,
                             jsonb_build_object(
                               'id', e.id, 'branchId', e.branch_id, 'title', e.title,
                               'description', e.description, 'location', e.location,
                               'startsOn', e.starts_on, 'endsOn', e.ends_on,
                               'startsAt', to_char(e.starts_at, 'HH24:MI'),
                               'endsAt', to_char(e.ends_at, 'HH24:MI'),
                               'classId', e.class_id, 'sectionId', e.section_id,
                               'publishedAt', e.published_at, 'updatedAt', e.updated_at) AS row
                        FROM school_event e
                       WHERE ${after(p, 'e.sync_xid', 'e.sync_seq', 'e.id')}
                         AND ${live}
                      UNION ALL
                      SELECT 'delete', ts.row_id, NULL::uuid, ts.sync_xid, ts.sync_seq, ts.row_id,
                             NULL::jsonb
                        FROM sync_tombstone ts
                       WHERE ts.table_name = 'school_event'
                         AND ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                         AND ts.sync_xid >= ${p.b}
                         AND ${was}
                         AND NOT EXISTS (
                           SELECT 1 FROM school_event e
                            WHERE e.id = ts.row_id AND ${live}
                         )
                    ) feed
                    ORDER BY feed.xid, feed.seq, feed.k
                    LIMIT ${limit}`,
            };
          },
        }),
      (row) =>
        row.op === 'upsert'
          ? {
              op: 'upsert',
              id: row.id!,
              row: present(row.row!) as unknown as SchoolEventSyncChange['row'],
            }
          : { op: 'delete', id: row.id! },
    );
  }

  /**
   * How far each child this person reaches got through each lesson, under
   * learning_progress - the rule GET /v1/learning/students/{id}/lessons reads
   * by. Rows belong to a child, so they leave and arrive with the child as
   * attendance does.
   */
  async contentProgress(
    tenantId: string,
    userId: string,
    query: SyncQuery,
  ): Promise<ContentProgressSyncPage> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.pull<ContentProgressSyncChange>(
      tenantId,
      query,
      async (client) => ({
        fingerprint: await this.studentFingerprint(client, 'content-progress', reach, userId, []),
        tombstones: true,
        build: (at) => {
          const filter: Filter = (alias) => this.scope.studentFilter(reach, userId, alias);
          const params = new Params(filter('s').params);
          const p = eventParams(params, at);
          const limit = params.add(at.limit);
          return {
            params: params.values,
            sql: `SELECT op, id, student_id, xid::text AS xid, seq::text AS seq, k, row FROM (
                    SELECT 'upsert' AS op, cp.id, cp.student_id, cp.sync_xid AS xid,
                           cp.sync_seq AS seq, cp.id AS k, ${PROGRESS_ROW('cp')} AS row
                      FROM content_progress cp
                      JOIN student s ON s.id = cp.student_id
                     WHERE ${after(p, 'cp.sync_xid', 'cp.sync_seq', 'cp.id')}
                       AND ${filter('s').sql}
                    UNION ALL ${ROW_DELETES(p, filter, 'content_progress')}
                    UNION ALL ${EVICTIONS(p, filter)}
                    UNION ALL ${MOVED_IN(p, filter, {
                      join: 'JOIN content_progress cp ON cp.student_id = s.id',
                      id: 'cp.id',
                      row: PROGRESS_ROW('cp'),
                    })}
                  ) feed
                  ORDER BY feed.xid, feed.seq, feed.k
                  LIMIT ${limit}`,
          };
        },
      }),
      (row) => {
        if (row.op === 'evict') return { op: 'evict', studentId: row.student_id! };
        if (row.op === 'delete') return { op: 'delete', id: row.id!, studentId: row.student_id! };
        return {
          op: 'upsert',
          id: row.id!,
          studentId: row.student_id!,
          row: present(row.row!) as unknown as ContentProgressSyncChange['row'],
        };
      },
    );
  }

  /** Every seat this person holds or held, and the channels they moderate. */
  private async chatSeats(client: PoolClient, userId: string): Promise<ChatSeats> {
    const { rows: seats } = await client.query<ChatSeats['seats'][number]>(
      `SELECT channel_id, member_role, left_at IS NOT NULL AS left, seated_during::text AS during
         FROM chat_channel_member WHERE user_id = $1 ORDER BY channel_id`,
      [userId],
    );
    const { rows: moderated } = await client.query<{ id: string }>(
      'SELECT id FROM chat_channel WHERE moderator_user_id = $1 ORDER BY id',
      [userId],
    );
    return { seats, moderated: moderated.map((r) => r.id) };
  }

  // ------------------------------------------------------------------ core

  /**
   * One page of one feed, in one transaction: the watermark, the caller's
   * fingerprint, and the page are read together, so the page is bounded by
   * the watermark it is labelled with.
   */
  private async pull<C>(
    tenantId: string,
    query: SyncQuery,
    describe: (client: PoolClient) => Promise<Feed>,
    toChange: (row: FeedRow) => C,
  ): Promise<Page<C>> {
    // Shape first, before any query: a malformed cursor is a 400.
    const given = query.since ? decodeCursor(query.since) : null;
    const pageSize = query.limit ?? DEFAULT_SYNC_LIMIT;

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ wm: string }>(
        'SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS wm',
      );
      const watermark = rows[0]!.wm;
      const feed = await describe(client);

      const reset =
        !given ||
        given.fingerprint !== feed.fingerprint ||
        (feed.tombstones && (await pastHorizon(client, given)));
      const from = reset ? startOfFeed(watermark, feed.fingerprint) : given;

      const { sql, params } = feed.build({ ...from, watermark, limit: pageSize + 1 });
      const result = await client.query<FeedRow>(sql, params);

      const hasMore = result.rows.length > pageSize;
      const page = result.rows.slice(0, pageSize);
      const last = page[page.length - 1];
      const next: SyncCursor = last ? { ...from, xid: last.xid, seq: last.seq, id: last.k } : from;

      return { reset, next: encodeCursor(next), hasMore, changes: page.map(toChange) };
    });
  }

  /**
   * The inputs to a student-reached feed's reach, hashed: whole school,
   * campuses, sections, the children this person is guardian of, the record
   * that is their own as a pupil, and the fields withheld. StudentScope says
   * only *whether* somebody is a guardian or a pupil; which children, and
   * which record, is what the phone holds, so it is read here.
   */
  private async studentFingerprint(
    client: PoolClient,
    feed: string,
    reach: StudentScope,
    userId: string,
    denied: readonly string[],
  ): Promise<string> {
    const children = reach.guardianOf
      ? (
          await client.query<{ student_id: string }>(
            'SELECT student_id FROM student_guardian WHERE user_id = $1 ORDER BY student_id',
            [userId],
          )
        ).rows.map((r) => r.student_id)
      : [];
    const own = reach.ownRecord
      ? (
          await client.query<{ id: string }>('SELECT id FROM student WHERE user_id = $1 ORDER BY id', [
            userId,
          ])
        ).rows.map((r) => r.id)
      : [];
    return fingerprint(feed, {
      everyone: reach.everyone,
      branchIds: [...reach.branchIds].sort(),
      sectionIds: [...reach.sectionIds].sort(),
      children,
      own,
      denied,
    });
  }

  /** ClassesService's rule: the sections (or classes) of enrolled children in reach. */
  private async reachedSections(
    client: PoolClient,
    reach: StudentScope,
    userId: string,
    column: 'sec.id' | 'sec.class_id',
  ): Promise<string[]> {
    const filter = this.scope.studentFilter(reach, userId, 's');
    const { rows } = await client.query<{ id: string }>(
      `SELECT DISTINCT ${column} AS id
         FROM section sec
         JOIN student s ON s.section_id = sec.id AND ${filter.sql}
        WHERE s.status = 'enrolled'
        ORDER BY 1`,
      filter.params,
    );
    return rows.map((r) => r.id);
  }
}

function fingerprint(feed: string, reach: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify({ v: FEED_VERSION, feed, reach }))
    .digest('hex');
}

/** A row from jsonb, with its timestamps in the API's usual form. */
function present(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const key of TIMESTAMPS) {
    const value = out[key];
    if (typeof value === 'string') out[key] = new Date(value).toISOString();
  }
  return out;
}

/**
 * Whether a cursor may have needed a tombstone that has been pruned (0087):
 * its position and its baseline both at or below the school's horizon. Such a
 * cursor starts the table over - the phone re-receives what it may hold and
 * deletes the rest - rather than carrying on and keeping a row whose removal
 * was pruned before it heard of it.
 */
async function pastHorizon(client: PoolClient, cursor: SyncCursor): Promise<boolean> {
  const { rows } = await client.query<{ p: string }>(
    'SELECT pruned_through::text AS p FROM sync_horizon',
  );
  const horizon = rows[0]?.p;
  if (horizon === undefined) return false;
  const position = BigInt(cursor.xid);
  const baseline = BigInt(cursor.baseline);
  return (position > baseline ? position : baseline) <= BigInt(horizon);
}

/** A published result with its grade worked out, as MarksService.results does. */
function result(raw: Record<string, unknown>): ExamResultSyncChange['row'] {
  const row = present(raw);
  const bands = row['bands'] as Band[] | null;
  delete row['bands'];
  const marks = row['marks'] === null ? null : Number(row['marks']);
  const total = Number(row['totalMarks']);
  const percentage = marks === null ? null : percentageOf(marks, total);
  const { grade, gradePoint, passed } = gradeOf(
    bands ? { id: '', name: '', revision: 0, bands } : null,
    percentage,
  );
  return {
    ...row,
    marks,
    totalMarks: total,
    percentage,
    grade,
    gradePoint,
    passed,
  } as unknown as ExamResultSyncChange['row'];
}
