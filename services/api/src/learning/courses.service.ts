import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { OpenTenant } from '../open/open-tenant';
import { translateLearning } from './library.service';
import { orientationOf } from './learning.dto';
import { recordDiscussionSeats } from '../chat/course-discussion';
import type {
  CourseDetail,
  CourseDiscussion,
  CourseEnrolmentResult,
  CourseFacets,
  CourseListQuery,
  CoursePage,
  CourseProgressReport,
  CourseSummary,
  CreateCourse,
  EnrolInCourse,
  PlaylistEntry,
  ReplacePlaylist,
  StudentCourseProgress,
  UpdateCourse,
} from './learning.dto';

/** A course update that changes nothing: thrown to leave the transaction with nothing written. */
class Unchanged extends Error {}

interface CourseRow {
  id: string;
  branch_id: string;
  class_id: string | null;
  subject_id: string | null;
  title: string;
  summary: string | null;
  academic_year: string;
  status: CourseSummary['status'];
  published_at: Date | null;
  category_slug: string | null;
  language: string;
  owner_name: string | null;
  item_count: string;
  active_enrolments: string;
  total: string;
}

/**
 * Courses, their playlists, who is on them and how far they got.
 *
 * Two things in here are worth reading before changing anything.
 *
 * **A playlist is replaced, not patched, and the positions come from the
 * order.** The client sends a list; this assigns 1..n from it. The alternative
 * - letting a caller send positions - puts the renumbering arithmetic in every
 * client and makes a gap or a collision somebody else's bug. 0034 made
 * `course_item_position_once` DEFERRABLE precisely so that the intermediate
 * states of such an update do not have to be legal, and this is the caller it
 * was made deferrable for.
 *
 * **Course completion is a join, not a column.** `content_progress` is keyed on
 * the child and the content item rather than on the enrolment, because the same
 * video sits in two courses and "did this child watch it" has one answer. So
 * "has this child finished this course" is: every required item in the playlist
 * has a completed progress row. There is no second copy of that number to drift
 * out of date, and `course_enrolment.completed_at` is the record of us having
 * *noticed*, written when the join first says yes.
 */
@Injectable()
export class CoursesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly open: OpenTenant,
  ) {}

  // ----------------------------------------------------------------- reading

  async list(tenantId: string, userId: string, query: CourseListQuery): Promise<CoursePage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;

    const params: unknown[] = [];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const where: string[] = ['TRUE'];

    // course.branch_id is NOT NULL, so unlike the library there is no
    // school-wide arm: every course belongs to a campus.
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) where.push('FALSE');
      else where.push(`c.branch_id = ANY(${p(reach.branchIds)}::uuid[])`);
    }

    if (query.branchId) where.push(`c.branch_id = ${p(query.branchId)}`);
    if (query.classId) where.push(`c.class_id = ${p(query.classId)}`);
    if (query.academicYear) where.push(`c.academic_year = ${p(query.academicYear)}`);
    if (query.language) where.push(`c.language = ${p(query.language)}`);
    if (query.categorySlug) where.push(`c.category_slug = ${p(query.categorySlug)}`);
    const words = (query.q ?? '').trim().replace(/\s+/g, ' ');
    if (words) {
      const like = p(`%${words.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
      where.push(`(c.title ILIKE ${like} OR c.summary ILIKE ${like})`);
    }
    // Everything but the status, for the status counts; then the status.
    const beforeStatus = [...where];
    const statusParams = [...params];
    if (query.status) where.push(`c.status = ${p(query.status)}`);
    if (query.statuses?.length) where.push(`c.status = ANY(${p(query.statuses)}::text[])`);
    const order = {
      newest: 'c.created_at DESC',
      oldest: 'c.created_at ASC',
      title_asc: 'lower(c.title) ASC',
      title_desc: 'lower(c.title) DESC',
      lessons: '(SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) DESC, c.created_at DESC',
    }[query.sort ?? 'newest'];
    const ordered = query.sort ? order : "(c.status = 'published') DESC, c.created_at DESC";

    let facets: CourseFacets = { status: { draft: 0, published: 0, archived: 0 } };
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const args = [...params, pageSize, (page - 1) * pageSize];
      const { rows: found } = await client.query<CourseRow>(
        `SELECT c.id, c.branch_id, c.class_id, c.subject_id, c.title, c.summary,
                c.academic_year, c.status, c.published_at, c.category_slug, c.language, owner.full_name AS owner_name,
                (SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) AS item_count,
                (SELECT count(*) FROM course_enrolment e
                  WHERE e.course_id = c.id AND e.status <> 'withdrawn') AS active_enrolments,
                count(*) OVER () AS total
           FROM course c
           LEFT JOIN app_user owner ON owner.id = c.owner_user_id
          WHERE ${where.join(' AND ')}
          -- Published first, then newest. The catalogue a teacher opens is the
          -- live courses; a draft is work in progress and belongs below them.
          ORDER BY ${ordered}, c.id DESC
          LIMIT $${args.length - 1} OFFSET $${args.length}`,
        args,
      );
      const { rows: counted } = await client.query<{ status: string; n: number }>(
        `SELECT c.status, count(*)::int AS n FROM course c WHERE ${beforeStatus.join(' AND ')} GROUP BY c.status`,
        statusParams,
      );
      facets = {
        status: {
          draft: counted.find((r) => r.status === 'draft')?.n ?? 0,
          published: counted.find((r) => r.status === 'published')?.n ?? 0,
          archived: counted.find((r) => r.status === 'archived')?.n ?? 0,
        },
      };
      return found;
    });

    // A page past the end has no rows to carry the total: count it.
    let total = rows.length ? Number(rows[0]!.total) : 0;
    if (!rows.length && page > 1) {
      total = await this.db.withTenant(tenantId, async (client) => {
        const { rows: n } = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM course c WHERE ${where.join(' AND ')}`,
          params,
        );
        return n[0]?.n ?? 0;
      });
    }

    return {
      items: rows.map((row) => this.summary(row)),
      page,
      pageSize,
      total,
      facets,
    };
  }

  /**
   * One course, its playlist, and its discussion if it has one.
   *
   * `userId` is whose seat in the discussion to report. The callers that
   * return a course after changing it pass none, and are told no seat.
   */
  async get(tenantId: string, id: string, userId?: string): Promise<CourseDetail> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const course = await client.query<CourseRow>(
        `SELECT c.id, c.branch_id, c.class_id, c.subject_id, c.title, c.summary,
                c.academic_year, c.status, c.published_at, c.category_slug, c.language, owner.full_name AS owner_name,
                (SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) AS item_count,
                (SELECT count(*) FROM course_enrolment e
                  WHERE e.course_id = c.id AND e.status <> 'withdrawn') AS active_enrolments,
                '1' AS total
           FROM course c
           LEFT JOIN app_user owner ON owner.id = c.owner_user_id
          WHERE c.id = $1`,
        [id],
      );
      if (!course.rows[0]) return null;

      const items = await client.query<{
        id: string;
        content_item_id: string;
        position: number;
        title: string;
        kind: PlaylistEntry['kind'];
        duration_seconds: number | null;
        is_required: boolean;
        locked_until_previous_complete: boolean;
        section_title: string | null;
        video_status: PlaylistEntry['videoStatus'];
        video_width: number | null;
        video_height: number | null;
        video_failure_reason: string | null;
      }>(
        `SELECT ci.id, ci.content_item_id, ci.position, c.title, c.kind, c.duration_seconds,
                ci.is_required, ci.locked_until_previous_complete, ci.section_title,
                v.status AS video_status, v.failure_reason AS video_failure_reason,
                v.width AS video_width, v.height AS video_height
           FROM course_item ci
           JOIN content_item c ON c.id = ci.content_item_id
           LEFT JOIN content_video v ON v.content_item_id = c.id
          WHERE ci.course_id = $1
          ORDER BY ci.position`,
        [id],
      );

      /*
       * The discussion, named. Its moderator's name and this person's current
       * seat are all the course screen draws; whether they may read the thread
       * is chat's question, asked when they open it.
       */
      const discussion = await client.query<{
        id: string;
        name: string;
        status: CourseDiscussion['status'];
        moderator_user_id: string;
        moderator_name: string | null;
        my_seat: CourseDiscussion['mySeat'];
      }>(
        `SELECT ch.id, ch.name, ch.status, ch.moderator_user_id,
                md.full_name AS moderator_name, m.member_role AS my_seat
           FROM chat_channel ch
           LEFT JOIN app_user md ON md.tenant_id = ch.tenant_id AND md.id = ch.moderator_user_id
           LEFT JOIN chat_channel_member m
             ON m.tenant_id = ch.tenant_id AND m.channel_id = ch.id
            AND m.user_id = $2 AND m.left_at IS NULL
          WHERE ch.course_id = $1`,
        [id, userId ?? null],
      );

      return { course: course.rows[0], items: items.rows, discussion: discussion.rows[0] };
    });

    // Row level security answers the same way for another school's course as
    // for one that does not exist, and so does this.
    if (!found) throw new NotFoundException('No such course.');

    return {
      ...this.summary(found.course),
      ownerName: found.course.owner_name,
      items: found.items.map((row) => ({
        id: row.id,
        contentItemId: row.content_item_id,
        position: row.position,
        title: row.title,
        kind: row.kind,
        durationSeconds: row.duration_seconds,
        isRequired: row.is_required,
        lockedUntilPreviousComplete: row.locked_until_previous_complete,
        sectionTitle: row.section_title,
        videoStatus: row.video_status ?? null,
        videoFailureReason: row.video_failure_reason,
        orientation: orientationOf(row.video_width, row.video_height),
      })),
      discussion: found.discussion
        ? {
            channelId: found.discussion.id,
            name: found.discussion.name,
            status: found.discussion.status,
            moderatorUserId: found.discussion.moderator_user_id,
            moderatorName: found.discussion.moderator_name,
            mySeat: found.discussion.my_seat ?? null,
          }
        : null,
    };
  }

  // ---------------------------------------------------------------- authoring

  async create(tenantId: string, userId: string, body: CreateCourse): Promise<CourseDetail> {
    if (body.categorySlug) await this.assertCategory(body.categorySlug);
    const id = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO course
             (tenant_id, branch_id, class_id, subject_id, title, summary,
              academic_year, owner_user_id, category_slug, language)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, 'en'))
           RETURNING id`,
          [
            tenantId,
            body.branchId,
            body.classId ?? null,
            body.subjectId ?? null,
            body.title,
            body.summary ?? null,
            body.academicYear,
            userId,
            body.categorySlug ?? null,
            body.language ?? null,
          ],
        );

        const created = rows[0]!;
        audit({
          action: 'course.created',
          entityType: 'course',
          entityId: created.id,
          branchId: body.branchId,
          summary: `Course "${body.title}" created as a draft for ${body.academicYear}`,
          after: { title: body.title, academicYear: body.academicYear, status: 'draft' },
        });
        return created.id;
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, id);
  }

  /**
   * Files a course under a marketplace category, or clears it (S4-API-14).
   *
   * The categories are the open tenant's (S4-API-17), which this tenant cannot
   * join to, so the slug is checked there. A change to a course already offered
   * to the network sends it back for review: the reviewer approved it under
   * the category it had, as they do for a changed lesson.
   */
  async setCategory(tenantId: string, id: string, categorySlug: string | null): Promise<CourseDetail> {
    if (categorySlug) await this.assertCategory(categorySlug);
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ title: string; branch_id: string; category_slug: string | null }>(
        'SELECT title, branch_id, category_slug FROM course WHERE id = $1 FOR UPDATE',
        [id],
      );
      const was = rows[0];
      if (!was) throw new NotFoundException('No such course.');
      if (was.category_slug === categorySlug) throw new Unchanged();
      await client.query('UPDATE course SET category_slug = $2 WHERE id = $1', [id, categorySlug]);
      await client.query('SELECT course_listing_network_follows_lessons($1)', [id]);
      audit({
        action: 'course.category_set',
        entityType: 'course',
        entityId: id,
        branchId: was.branch_id,
        summary: categorySlug
          ? `Course "${was.title}" filed under ${categorySlug}`
          : `Course "${was.title}" taken out of its category`,
        before: { categorySlug: was.category_slug },
        after: { categorySlug },
      });
    }).catch((error: unknown) => {
      // The same category again is a no-op, not a 500 for an unaudited transaction.
      if (error instanceof Unchanged) return;
      throw error;
    });
    return this.get(tenantId, id);
  }

  /**
   * Changes the course's own words: its title, summary or language (S4-PUB-06).
   *
   * Only what is sent changes, and a send that changes nothing writes nothing -
   * not even an audit row, so a studio saving on blur does not fill the trail
   * with no-ops. A real change to a course already offered to the network sends
   * it back for review, in the same transaction, as a lesson change does.
   */
  async update(tenantId: string, id: string, body: UpdateCourse): Promise<CourseDetail> {
    await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{
          title: string;
          summary: string | null;
          language: string;
          branch_id: string;
        }>('SELECT title, summary, language, branch_id FROM course WHERE id = $1 FOR UPDATE', [id]);
        const was = rows[0];
        if (!was) throw new NotFoundException('No such course.');

        const next = {
          title: body.title !== undefined ? body.title.trim() : was.title,
          summary: body.summary !== undefined ? body.summary?.trim() || null : was.summary,
          language: body.language ?? was.language,
        };
        const changed = (['title', 'summary', 'language'] as const).filter((k) => next[k] !== was[k]);
        // mutate() refuses a transaction with no audit event, so nothing to say rolls back.
        if (changed.length === 0) throw new Unchanged();

        await client.query('UPDATE course SET title = $2, summary = $3, language = $4 WHERE id = $1', [
          id,
          next.title,
          next.summary,
          next.language,
        ]);
        await client.query('SELECT course_listing_network_follows_lessons($1)', [id]);
        audit({
          action: 'course.updated',
          entityType: 'course',
          entityId: id,
          branchId: was.branch_id,
          summary: `Course "${next.title}" changed: ${changed.join(', ')}`,
          before: Object.fromEntries(changed.map((k) => [k, was[k]])),
          after: Object.fromEntries(changed.map((k) => [k, next[k]])),
        });
      })
      .catch((error: unknown) => {
        if (error instanceof Unchanged) return;
        throw translateLearning(error);
      });
    return this.get(tenantId, id);
  }

  private async assertCategory(slug: string): Promise<void> {
    const open = await this.open.ids();
    const found = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query('SELECT 1 FROM market_category WHERE slug = $1', [slug]);
      return rows.length > 0;
    });
    if (!found) throw new UnprocessableEntityException(`There is no marketplace category "${slug}".`);
  }

  /**
   * Sets the whole playlist, in the order given.
   *
   * The deferred constraint is the point. Dragging item five above item two
   * renumbers a run of rows and every intermediate state of that collides on
   * `(tenant, course, position)`; checking immediately would force a shuffle
   * through impossible positions - negatives, or position + 1000 - which is the
   * kind of workaround that ships and stays. `SET CONSTRAINTS ... DEFERRED` is
   * what 0034 made the constraint DEFERRABLE for, and it is checked at COMMIT,
   * so a playlist that really does have two items at position 3 is still
   * refused.
   *
   * Items are upserted rather than deleted and reinserted, so that a lesson
   * that stays in the playlist keeps the `created_at` saying when it was added.
   * The approval trigger does the rest: unapproved content cannot be inserted
   * here at all.
   */
  async setPlaylist(
    tenantId: string,
    id: string,
    body: ReplacePlaylist,
  ): Promise<CourseDetail> {
    const seen = new Set<string>();
    for (const item of body.items) {
      if (seen.has(item.contentItemId)) {
        throw new BadRequestException(
          `${item.contentItemId} appears twice in this playlist. The same lesson twice is a ` +
            'mistake, not a repetition.',
        );
      }
      seen.add(item.contentItemId);
    }

    /*
     * A section is a run of consecutive lessons with one title (0091). A title
     * that comes back after another section has begun is one section split in
     * two - nearly always a drag that left a lesson behind - so it is refused
     * rather than quietly shown as two sections with the same name.
     */
    const closed = new Set<string>();
    let open: string | null = null;
    for (const item of body.items) {
      const title = item.sectionTitle?.trim() || null;
      if (title === open) continue;
      if (open !== null) closed.add(open);
      if (title !== null && closed.has(title)) {
        throw new BadRequestException(
          `The section "${title}" appears in two separate places in this playlist. A section ` +
            'is one run of lessons: keep its lessons together.',
        );
      }
      open = title;
    }

    await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          branch_id: string;
          items: string;
        }>(
          `SELECT c.title, c.branch_id,
                  (SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) AS items
             FROM course c WHERE c.id = $1`,
          [id],
        );
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such course.');

        await client.query('SET CONSTRAINTS course_item_position_once DEFERRED');

        const contentIds = body.items.map((i) => i.contentItemId);
        // Out first, so a lesson being moved out and another moved in cannot
        // collide on the content uniqueness in between.
        await client.query(
          `DELETE FROM course_item
            WHERE course_id = $1 AND NOT (content_item_id = ANY($2::uuid[]))`,
          [id, contentIds],
        );

        if (body.items.length) {
          await client.query(
            `INSERT INTO course_item
               (tenant_id, course_id, content_item_id, position, is_required,
                locked_until_previous_complete, section_title)
             SELECT $1, $2, * FROM unnest(
               $3::uuid[], $4::int[], $5::boolean[], $6::boolean[], $7::text[]
             )
             ON CONFLICT (tenant_id, course_id, content_item_id) DO UPDATE
               SET position = excluded.position,
                   is_required = excluded.is_required,
                   locked_until_previous_complete =
                     excluded.locked_until_previous_complete,
                   section_title = excluded.section_title`,
            [
              tenantId,
              id,
              contentIds,
              body.items.map((_, index) => index + 1),
              body.items.map((i) => i.isRequired ?? true),
              body.items.map((i) => i.lockedUntilPreviousComplete ?? false),
              body.items.map((i) => i.sectionTitle?.trim() || null),
            ],
          );
        }

        audit({
          action: 'course.playlist_changed',
          entityType: 'course',
          entityId: id,
          branchId: was.branch_id,
          summary:
            `The playlist of "${was.title}" went from ${was.items} items to ` +
            `${body.items.length}`,
          before: { itemCount: Number(was.items) },
          after: {
            itemCount: body.items.length,
            required: body.items.filter((i) => i.isRequired ?? true).length,
            sections: new Set(body.items.map((i) => i.sectionTitle?.trim()).filter(Boolean)).size,
            // Named rather than listed in full: the playlist is readable from
            // the course, and an audit summary is not a second copy of it.
            contentItemIds: contentIds.slice(0, 20),
          },
        });
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, id);
  }

  /**
   * Publishes a draft.
   *
   * An empty course cannot be published. 0034 does not forbid it - a course
   * with no items is a legal row and a reasonable intermediate state while
   * somebody builds one - but publishing is the act of putting it in front of
   * children, and a published course with nothing in it is a playlist a class
   * opens onto nothing. The approval trigger already guarantees that whatever
   * is in there has been approved, so this is the only gate publishing needs.
   */
  async publish(tenantId: string, id: string): Promise<CourseDetail> {
    await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          branch_id: string;
          status: string;
          items: string;
        }>(
          `SELECT c.title, c.branch_id, c.status,
                  (SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) AS items
             FROM course c WHERE c.id = $1`,
          [id],
        );
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such course.');

        if (was.status === 'published') {
          throw new ConflictException('That course is already published.');
        }
        if (was.status === 'archived') {
          throw new ConflictException(
            'That course is archived. Last year’s completions are explained by the date it ' +
              'went live, so it is copied into a new course rather than republished.',
          );
        }
        if (Number(was.items) === 0) {
          throw new UnprocessableEntityException(
            'A course with nothing in it cannot be published: a class would open onto an ' +
              'empty playlist. Add the lessons first.',
          );
        }

        await client.query(
          "UPDATE course SET status = 'published', published_at = now() WHERE id = $1",
          [id],
        );

        audit({
          action: 'course.published',
          entityType: 'course',
          entityId: id,
          branchId: was.branch_id,
          summary: `Course "${was.title}" was published with ${was.items} items`,
          before: { status: was.status },
          after: { status: 'published', itemCount: Number(was.items) },
        });
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, id);
  }

  // --------------------------------------------------------------- enrolment

  /**
   * Puts children on a course.
   *
   * Replay-safe by construction: one row per child per course, so "assign to
   * 8-C" pressed twice on a bad connection produces one enrolment each. The
   * reply says which of the three things happened to each child, because a
   * teacher who presses it twice should be told "already on" rather than shown
   * the same success twice.
   *
   * A withdrawn child being re-added is reinstated rather than inserted, since
   * 0034 grants no DELETE here: the row keeps the fact that they were on it
   * before, and there is no way to tell a child who was never enrolled from one
   * whose row was removed.
   *
   * Reach is checked inside the query, for every child, like the attendance
   * batch - a list is not one row, so the guard's single-row check cannot do it,
   * and filtering in JavaScript after the write would be too late.
   */
  async enrol(
    tenantId: string,
    userId: string,
    id: string,
    body: EnrolInCourse,
  ): Promise<CourseEnrolmentResult> {
    if (!body.studentIds?.length && !body.sectionId) {
      throw new BadRequestException(
        'Name the children to enrol, or the section to enrol. Neither means nobody.',
      );
    }

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const tenant = p(tenantId);
    const course = p(id);
    const enroller = p(userId);
    const source = p(body.source ?? 'section');
    const ids = p(body.studentIds ?? []);
    const section = p(body.sectionId ?? null);

    const outcome = await this.db
      .mutate(async (client, audit) => {
        const course_ = await client.query<{ title: string; branch_id: string; status: string }>(
          'SELECT title, branch_id, status FROM course WHERE id = $1',
          [id],
        );
        const was = course_.rows[0];
        if (!was) throw new NotFoundException('No such course.');

        const { rows } = await client.query<{ student_id: string; outcome: string }>(
          `WITH wanted AS (
             SELECT s.id AS student_id
               FROM student s
              WHERE (s.id = ANY(${ids}::uuid[])
                     OR (${section}::uuid IS NOT NULL AND s.section_id = ${section}::uuid))
                /*
                 * A child who has left is not enrolled in next term's course.
                 * Withdrawn and alumni, not "status = enrolled": a suspended
                 * child is still a pupil of the school and still has work set,
                 * and dropping them from an assignment would make a suspension
                 * quietly also a removal from the curriculum.
                 */
                AND s.status NOT IN ('withdrawn', 'alumni')
                AND ${filter.sql}
           ),
           prior AS (
             SELECT e.student_id, e.status
               FROM course_enrolment e
               JOIN wanted w ON w.student_id = e.student_id
              WHERE e.course_id = ${course}
           ),
           written AS (
             INSERT INTO course_enrolment
               (tenant_id, course_id, student_id, source, enrolled_by_user_id)
             SELECT ${tenant}, ${course}, w.student_id, ${source}, ${enroller}
               FROM wanted w
             ON CONFLICT (tenant_id, course_id, student_id) DO UPDATE
               -- Reinstating only. An active enrolment is left exactly as it
               -- is: overwriting source and enroller on a replay would rewrite
               -- who put the child on the course and why.
               SET status = 'active',
                   completed_at = NULL
               WHERE course_enrolment.status = 'withdrawn'
             RETURNING student_id
           )
           SELECT w.student_id,
                  CASE WHEN pr.student_id IS NULL THEN 'enrolled'
                       WHEN pr.status = 'withdrawn' THEN 'reinstated'
                       ELSE 'already' END AS outcome
             FROM wanted w
             LEFT JOIN prior pr ON pr.student_id = w.student_id`,
          params,
        );
        const counts = {
          enrolled: rows.filter((r) => r.outcome === 'enrolled').length,
          reinstated: rows.filter((r) => r.outcome === 'reinstated').length,
          alreadyEnrolled: rows.filter((r) => r.outcome === 'already').length,
        };

        /*
         * One event for the act, always - even when nothing changed.
         *
         * Enrolling is one of the four auditable decisions 0034 names, and a
         * replay that changed nothing is still the evidence that a school's
         * console reached us. The per-child rows are not written as separate
         * events: forty children assigned in one press is one act, which is the
         * same judgement the attendance batch made.
         */
        audit({
          action: 'course.enrolled',
          entityType: 'course',
          entityId: id,
          branchId: was.branch_id,
          summary:
            `${counts.enrolled} children enrolled in "${was.title}", ` +
            `${counts.reinstated} reinstated, ${counts.alreadyEnrolled} already on it`,
          after: { source: body.source ?? 'section', sectionId: body.sectionId ?? null, ...counts },
        });

        // An enrolment is a seat in the course's discussion, if it has one (0052).
        await recordDiscussionSeats(
          client,
          audit,
          { entityType: 'course', entityId: id, branchId: was.branch_id },
          'an enrolment',
        );

        return counts;
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return { courseId: id, ...outcome };
  }

  // ---------------------------------------------------------------- progress

  /**
   * Who is where in this course.
   *
   * The join 0034 points at: every required item in the playlist against the
   * progress rows for that child and that content. A child who watched the
   * video in another course has watched it here too, which is the whole reason
   * `content_progress` is keyed the way it is, and this query is where that
   * decision pays.
   *
   * `course_enrolment.completed_at` is updated as a side effect when the join
   * first says a child has finished everything required. That is a mutation and
   * it is audited - finishing a course is a fact a certificate might one day
   * rest on, and unlike a watch heartbeat there are forty of them a term rather
   * than forty thousand a day.
   */
  async progress(tenantId: string, userId: string, id: string): Promise<CourseProgressReport> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const course = p(id);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const exists = await client.query('SELECT 1 FROM course WHERE id = $1', [id]);
      if (!exists.rowCount) throw new NotFoundException('No such course.');

      const { rows: found } = await client.query<{
        student_id: string;
        student_name: string;
        enrolment_status: StudentCourseProgress['enrolmentStatus'];
        required_complete: string;
        required_total: string;
        watched_ms: string;
        completed_at: Date | null;
      }>(
        `WITH required AS (
           SELECT ci.content_item_id
             FROM course_item ci
            WHERE ci.course_id = ${course} AND ci.is_required
         ),
         every_item AS (
           SELECT ci.content_item_id FROM course_item ci WHERE ci.course_id = ${course}
         )
         SELECT e.student_id,
                s.full_name AS student_name,
                e.status AS enrolment_status,
                (SELECT count(*) FROM required r
                   JOIN content_progress cp
                     ON cp.content_item_id = r.content_item_id
                    AND cp.student_id = e.student_id
                  WHERE cp.completed_at IS NOT NULL) AS required_complete,
                (SELECT count(*) FROM required) AS required_total,
                coalesce((SELECT sum(cp.watched_ms) FROM every_item i
                   JOIN content_progress cp
                     ON cp.content_item_id = i.content_item_id
                    AND cp.student_id = e.student_id), 0) AS watched_ms,
                e.completed_at
           FROM course_enrolment e
           JOIN student s ON s.id = e.student_id
          WHERE e.course_id = ${course}
            AND ${filter.sql}
          ORDER BY s.full_name, e.student_id`,
        params,
      );
      return found;
    });

    const requiredTotal = rows.length ? Number(rows[0]!.required_total) : 0;

    /*
     * Children who have just finished, noticed now.
     *
     * Deliberately not a trigger on content_progress. A trigger there would
     * fire on every heartbeat of every child - which is the write volume 0034
     * refused to audit - and would have to re-run this join each time. Noticing
     * when somebody reads the report is cheaper and no less correct: the join
     * is the truth, and completed_at is only our record of having seen it.
     *
     * Required-total zero means a playlist with nothing required, and nobody
     * "finishes" that by doing nothing.
     */
    const newlyFinished = rows.filter(
      (row) =>
        requiredTotal > 0 &&
        Number(row.required_complete) >= requiredTotal &&
        row.completed_at === null &&
        row.enrolment_status === 'active',
    );

    if (newlyFinished.length) {
      await this.db
        .mutate(async (client, audit) => {
          const { rows: marked } = await client.query<{ student_id: string }>(
            `UPDATE course_enrolment
                SET status = 'completed', completed_at = now()
              WHERE course_id = $1
                AND student_id = ANY($2::uuid[])
                -- Re-checked under this transaction's snapshot. Another reader
                -- of the same report a moment earlier may already have marked
                -- them, and marking twice would move the date.
                AND status = 'active'
                AND completed_at IS NULL
              RETURNING student_id`,
            [id, newlyFinished.map((r) => r.student_id)],
          );

          if (!marked.length) {
            // Somebody else got there first. Nothing changed, so there is
            // nothing to record - and mutate() refuses an unaudited
            // transaction, so this has to say so rather than return quietly.
            audit({
              action: 'course.completion_noticed',
              entityType: 'course',
              entityId: id,
              summary: 'A completion sweep found nothing left to mark',
            });
            return;
          }

          for (const row of marked) {
            audit({
              action: 'course.completed',
              entityType: 'student',
              entityId: row.student_id,
              summary: `Finished every required item in this course (${requiredTotal} of them)`,
              after: { courseId: id, requiredTotal },
            });
          }
        })
        .catch((error: unknown) => {
          throw translateLearning(error);
        });
    }

    const finished = new Set(newlyFinished.map((r) => r.student_id));

    return {
      courseId: id,
      requiredTotal,
      students: rows.map((row) => ({
        studentId: row.student_id,
        studentName: row.student_name,
        enrolmentStatus: finished.has(row.student_id) ? 'completed' : row.enrolment_status,
        requiredComplete: Number(row.required_complete),
        requiredTotal: Number(row.required_total),
        watchedMs: Number(row.watched_ms),
        completedAt: finished.has(row.student_id)
          ? new Date().toISOString()
          : (row.completed_at?.toISOString() ?? null),
      })),
    };
  }

  private summary(row: CourseRow): CourseSummary {
    return {
      id: row.id,
      branchId: row.branch_id,
      classId: row.class_id,
      subjectId: row.subject_id,
      title: row.title,
      summary: row.summary,
      academicYear: row.academic_year,
      status: row.status,
      publishedAt: row.published_at?.toISOString() ?? null,
      categorySlug: row.category_slug,
      language: row.language,
      itemCount: Number(row.item_count),
      activeEnrolments: Number(row.active_enrolments),
    };
  }
}
