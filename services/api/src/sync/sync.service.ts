import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import type { StudentScope } from '../authz/scope.service';
import { decodeCursor, encodeCursor, startOfFeed } from './sync-cursor';
import type { SyncCursor } from './sync-cursor';
import { DEFAULT_SYNC_LIMIT } from './sync.dto';
import type {
  AttendanceMarkSyncChange,
  AttendanceMarkSyncPage,
  ClassSyncChange,
  ClassSyncPage,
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
const TIMESTAMPS = ['updatedAt', 'photoUpdatedAt'];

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
  readonly build: (at: Position) => { sql: string; params: unknown[] };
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
const TOMBSTONES = (table: 'student' | 'attendance_mark', reason?: 'moved') =>
  `(SELECT t.*, t.student_id AS id,
           (SELECT st.user_id FROM student st WHERE st.id = t.student_id) AS user_id
      FROM sync_tombstone t
     WHERE t.table_name = '${table}'${reason ? ` AND t.reason = '${reason}'` : ''})`;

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
                    UNION ALL
                    -- Marks deleted, sent to whoever reached the child.
                    SELECT 'delete', ts.row_id, ts.student_id, ts.sync_xid, ts.sync_seq, ts.row_id, NULL
                      FROM ${TOMBSTONES('attendance_mark')} ts
                     WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                       AND ts.sync_xid >= ${p.b}
                       AND ${filter('ts').sql}
                    UNION ALL
                    -- A child who left reach, by moving or by being deleted:
                    -- every mark held for them goes, though none changed.
                    SELECT 'evict', NULL, ts.row_id, ts.sync_xid, ts.sync_seq, ts.row_id, NULL
                      FROM ${TOMBSTONES('student')} ts
                     WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'ts.row_id')}
                       AND ts.sync_xid >= ${p.b}
                       AND ${filter('ts').sql}
                       AND NOT EXISTS (
                         SELECT 1 FROM student s WHERE s.id = ts.row_id AND ${filter('s').sql}
                       )
                    UNION ALL
                    -- A child who moved into reach brings their marks, which
                    -- did not change either, at the position of the move.
                    SELECT 'upsert', m.id, m.student_id, ts.sync_xid, ts.sync_seq, m.id, ${MARK_ROW('m')}
                      FROM ${TOMBSTONES('student', 'moved')} ts
                      JOIN student s ON s.id = ts.row_id
                      JOIN attendance_mark m ON m.student_id = s.id
                     WHERE ${after(p, 'ts.sync_xid', 'ts.sync_seq', 'm.id')}
                       AND ts.sync_xid >= ${p.b}
                       AND ${filter('s').sql}
                       AND NOT coalesce(${filter('ts').sql}, false)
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

      const reset = !given || given.fingerprint !== feed.fingerprint;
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
