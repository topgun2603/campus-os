import { Injectable } from '@nestjs/common';
import { ScopeService } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import { saleAmounts } from '../payments/sale-split';
import type {
  CourseStoreEntry,
  CourseStoreFacet,
  CourseStorePage,
  CourseStoreQuery,
} from './store.dto';

interface ShelfRow {
  id: string;
  branch_id: string;
  title: string;
  summary: string | null;
  academic_year: string;
  class_id: string | null;
  class_name: string | null;
  subject_id: string | null;
  subject_name: string | null;
  published_at: Date | null;
  item_count: string;
  price_paise: string;
  gst_rate_bp: number;
  creator_share_bp: number;
  creator_name: string | null;
  held: boolean;
  total: string;
}

interface FacetRow {
  kind: 'class' | 'subject';
  name: string;
  ids: string[];
  courses: string;
}

/** At most this many words of a search are used; the rest are a paste, not a query. */
const MAX_WORDS = 10;

/**
 * The store's shelf: what is on sale to this person, in one call.
 *
 * Before this, a phone stitched the store together from three places - the
 * course list for ids, the academic year for the names on the chips (which
 * needs student_records, and so failed for anybody without it), and one
 * listing call per course for the price - and then searched one page of it
 * in memory. This is that, done once, on the server, with the same rules.
 *
 * **On sale means two things, both required.** The course is published and
 * its listing is on sale. A draft never had a listing that could be bought
 * (setListing refuses one), but an archived course can still carry a listing
 * nobody took off sale, and the purchase path refuses both - so the shelf
 * does too. A course the shelf shows is one `buyCourse` will open an order for.
 *
 * **Reached the way listCourses is.** The campuses the caller works at, or the
 * whole school for a grant with no campus; inside one school by row level
 * security, so another school's courses are not filtered out here - they are
 * never seen.
 *
 * **The price is the listing's arithmetic, not a second copy of it.** Tax on
 * one seat is computed by the same saleAmounts the checkout uses, so the
 * total on the card is the amount the aggregator will be asked for.
 */
@Injectable()
export class StoreService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async shelf(tenantId: string, userId: string, query: CourseStoreQuery): Promise<CourseStorePage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;

    const params: unknown[] = [];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    // What is on the shelf at all: on sale, and on a campus this person reaches.
    const onSale: string[] = ["c.status = 'published'", 'l.on_sale'];
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone) {
      onSale.push(reach.branchIds.length ? `c.branch_id = ANY(${p(reach.branchIds)}::uuid[])` : 'FALSE');
    }
    // The chip query uses only these. Postgres refuses a parameter it is sent
    // and never told the type of, so it is sent only the ones it names.
    const shelfParams = params.slice();

    // What this request narrows it to. The chips are not narrowed by these,
    // so choosing "Grade 10" does not take "Grade 9" off the row of chips.
    const narrowed: string[] = ['TRUE'];
    if (query.classId?.length) narrowed.push(`s.class_id = ANY(${p(query.classId)}::uuid[])`);
    if (query.subjectId?.length) narrowed.push(`s.subject_id = ANY(${p(query.subjectId)}::uuid[])`);

    const words = (query.q ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .slice(0, MAX_WORDS);
    if (words.length) {
      /*
       * Every word, somewhere. strpos rather than LIKE, so a search for "100%"
       * or "a_b" means those characters and not a pattern - there is nothing
       * to escape because nothing is interpreted.
       */
      narrowed.push(
        `NOT EXISTS (SELECT 1 FROM unnest(${p(words)}::text[]) AS w(word)
                      WHERE strpos(s.haystack, w.word) = 0)`,
      );
    }

    /*
     * Whose seat `held` is about: the named child, whose reach the guard has
     * already checked, or the caller. The same two arms the purchase path
     * asks before refusing a second seat, so `held` true is exactly "buying
     * this would be refused".
     */
    const child = p(query.studentId ?? null);
    const caller = p(userId);

    const shelf = `
      WITH shelf AS (
        SELECT c.id, c.branch_id, c.title, c.summary, c.academic_year, c.class_id,
               cl.name AS class_name, cl.ordinal AS class_ordinal,
               c.subject_id, sub.name AS subject_name, sub.ordinal AS subject_ordinal,
               c.published_at, c.created_at,
               l.price_paise, l.gst_rate_bp, l.creator_share_bp,
               creator.full_name AS creator_name,
               lower(concat_ws(' ', c.title, c.summary, cl.name, sub.name)) AS haystack
          FROM course c
          JOIN course_listing l ON l.course_id = c.id
          LEFT JOIN class cl ON cl.id = c.class_id
          LEFT JOIN subject sub ON sub.id = c.subject_id
          LEFT JOIN app_user creator ON creator.id = l.creator_user_id
         WHERE ${onSale.join(' AND ')}
      )`;

    const { rows, facets } = await this.db.withTenant(tenantId, async (client) => {
      const args = [...params, pageSize, (page - 1) * pageSize];
      const found = await client.query<ShelfRow>(
        `${shelf}
         SELECT s.id, s.branch_id, s.title, s.summary, s.academic_year, s.class_id, s.class_name,
                s.subject_id, s.subject_name, s.published_at, s.price_paise, s.gst_rate_bp,
                s.creator_share_bp, s.creator_name,
                (SELECT count(*) FROM course_item ci WHERE ci.course_id = s.id) AS item_count,
                EXISTS (
                  SELECT 1 FROM course_entitlement e
                   WHERE e.course_id = s.id AND e.status = 'active'
                     AND ((${child}::uuid IS NOT NULL AND e.student_id = ${child}::uuid)
                          OR (${child}::uuid IS NULL AND e.holder_user_id = ${caller}::uuid))
                ) AS held,
                count(*) OVER () AS total
           FROM shelf s
          WHERE ${narrowed.join(' AND ')}
          -- Newest on the shelf first. A title breaks a tie, and the id a tie
          -- between two titles, so a page boundary never moves a course.
          ORDER BY s.published_at DESC NULLS LAST, s.title, s.id
          LIMIT $${args.length - 1} OFFSET $${args.length}`,
        args,
      );

      /*
       * The chips, over the whole shelf rather than this page of it. One chip
       * per name, carrying every id by that name: the same class name is a
       * different row on each campus and in each year, and a parent choosing
       * "Grade 10" means all of them. In the school's order - the lowest
       * ordinal any campus gives the name - then alphabetically.
       */
      const chips = await client.query<FacetRow>(
        `${shelf}
         SELECT 'class' AS kind, s.class_name AS name,
                array_agg(DISTINCT s.class_id)::text[] AS ids, count(*) AS courses,
                min(s.class_ordinal) AS ordinal
           FROM shelf s WHERE s.class_id IS NOT NULL
          GROUP BY s.class_name
         UNION ALL
         SELECT 'subject', s.subject_name, array_agg(DISTINCT s.subject_id)::text[], count(*),
                min(s.subject_ordinal)
           FROM shelf s WHERE s.subject_id IS NOT NULL
          GROUP BY s.subject_name
          ORDER BY kind, ordinal, name`,
        shelfParams,
      );

      return { rows: found.rows, facets: chips.rows };
    });

    const facet = (kind: FacetRow['kind']): CourseStoreFacet[] =>
      facets
        .filter((row) => row.kind === kind)
        .map((row) => ({ name: row.name, ids: row.ids, courses: Number(row.courses) }));

    return {
      items: rows.map(toEntry),
      page,
      pageSize,
      total: rows.length ? Number(rows[0]!.total) : 0,
      classes: facet('class'),
      subjects: facet('subject'),
    };
  }
}

function toEntry(row: ShelfRow): CourseStoreEntry {
  const one = saleAmounts({
    unitPricePaise: Number(row.price_paise),
    seats: 1,
    gstRateBp: row.gst_rate_bp,
    creatorShareBp: row.creator_share_bp,
  });
  return {
    id: row.id,
    branchId: row.branch_id,
    title: row.title,
    summary: row.summary,
    academicYear: row.academic_year,
    classId: row.class_id,
    className: row.class_name,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    publishedAt: row.published_at?.toISOString() ?? null,
    itemCount: Number(row.item_count),
    pricePaise: Number(row.price_paise),
    gstRateBp: row.gst_rate_bp,
    taxPaise: one.taxPaise,
    totalPaise: one.totalPaise,
    creatorName: row.creator_name,
    held: row.held,
  };
}
