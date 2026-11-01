import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { OpenTenant } from '../open/open-tenant';
import { saleAmounts } from '../payments/sale-split';
import { FileStore, tenantOf } from '../storage/storage.service';
import { ratingAverage } from './reviews.service';
import type { BrandScope } from './brands.service';
import type { ObjectStream } from '../storage/storage.service';
import type {
  MarketCategoryList,
  MarketCourse,
  MarketCoursePage,
  MarketCoursesQuery,
  MarketCreator,
} from './market.dto';

/**
 * The columns a signed-out visitor may see, and no others. Seller ids, review
 * notes and the seller's course and listing ids stay in the row. Every read
 * adds `status = 'listed'`: under-review and withdrawn entries do not exist as
 * far as this service is concerned.
 */
const PUBLIC_COLUMNS = `
  e.id, e.slug, e.title, e.summary, e.class_label, e.subject_label, e.category_slug,
  e.language, e.lesson_count, e.price_paise, e.gst_rate_bp, e.seller_name, e.seller_slug,
  e.listed_at, e.rating_count, e.rating_total`;

interface Row {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  class_label: string | null;
  subject_label: string | null;
  category_slug: string | null;
  language: string;
  lesson_count: number;
  price_paise: string;
  gst_rate_bp: number;
  seller_name: string;
  seller_slug: string;
  listed_at: Date;
  rating_count: number;
  rating_total: number;
}

const DEFAULT_LIMIT = 20;
/** Deep paging is a scraping shape, not a browsing one. */
const MAX_OFFSET = 1000;

function toCourse(row: Row): MarketCourse {
  const one = saleAmounts({
    unitPricePaise: Number(row.price_paise),
    seats: 1,
    gstRateBp: row.gst_rate_bp,
    creatorShareBp: 0,
  });
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    classLabel: row.class_label,
    subjectLabel: row.subject_label,
    categorySlug: row.category_slug,
    language: row.language,
    lessonCount: row.lesson_count,
    pricePaise: one.pricePaise,
    gstRateBp: row.gst_rate_bp,
    taxPaise: one.taxPaise,
    totalPaise: one.totalPaise,
    seller: { name: row.seller_name, slug: row.seller_slug },
    listedAt: row.listed_at.toISOString(),
    ratingAverage: ratingAverage(row.rating_count, row.rating_total),
    ratingCount: row.rating_count,
  };
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const match = /^o(\d{1,4})$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  const offset = match ? Number(match[1]) : NaN;
  if (!Number.isInteger(offset) || offset > MAX_OFFSET) {
    throw new BadRequestException('That page cursor is not valid.');
  }
  return offset;
}

const encodeCursor = (offset: number): string => Buffer.from(`o${offset}`).toString('base64url');

/**
 * The marketplace catalogue for a visitor who is not signed in (S4-API-17).
 *
 * It reads the open tenant by id, through ordinary row level security, so a
 * school's own rows are unreachable by construction: catalogue entries are a
 * projection we wrote there at approval (ADR-0014).
 */
@Injectable()
export class MarketService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly files: FileStore,
  ) {}

  async courses(query: MarketCoursesQuery, scope: BrandScope = null): Promise<MarketCoursePage> {
    const { tenantId } = await this.open.ids();
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = decodeCursor(query.cursor);
    const q = (query.q ?? '').trim().replace(/\s+/g, ' ');
    if (
      query.minPricePaise !== undefined &&
      query.maxPricePaise !== undefined &&
      query.minPricePaise > query.maxPricePaise
    ) {
      throw new BadRequestException('minPricePaise is above maxPricePaise.');
    }

    const params: unknown[] = [];
    const arg = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    const where = [`e.status = 'listed'`];
    // A white-label site lists its own seller's courses only (S4-PUB-24).
    if (scope) where.push(`e.seller_tenant_id = ${arg(scope.sellerTenantId)}`);
    let rank = '0';
    if (q) {
      const text = arg(q);
      const like = arg(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      // Full text on the words; trigram similarity and a substring match catch
      // a typo or a stem the 'simple' dictionary does not ("algbra", "alge").
      where.push(
        `(e.search_tsv @@ websearch_to_tsquery('simple', ${text}) OR word_similarity(${text}, e.title) >= 0.4 OR e.title ILIKE ${like})`,
      );
      rank = `(ts_rank(e.search_tsv, websearch_to_tsquery('simple', ${text})) * 2 + word_similarity(${text}, e.title))`;
    }
    if (query.category) where.push(`e.category_slug = ${arg(query.category)}`);
    if (query.language) where.push(`e.language = ${arg(query.language)}`);
    if (query.minPricePaise !== undefined) where.push(`e.price_paise >= ${arg(query.minPricePaise)}`);
    if (query.maxPricePaise !== undefined) where.push(`e.price_paise <= ${arg(query.maxPricePaise)}`);

    const sort = query.sort ?? (q ? 'relevance' : 'newest');
    const order =
      sort === 'price_asc'
        ? 'e.price_paise ASC, e.listed_at DESC'
        : sort === 'price_desc'
          ? 'e.price_paise DESC, e.listed_at DESC'
          : sort === 'rating'
            ? '(e.rating_total::numeric / NULLIF(e.rating_count, 0)) DESC NULLS LAST, e.rating_count DESC, e.listed_at DESC'
            : sort === 'relevance' && q
              ? 'rank DESC, e.listed_at DESC'
              : 'e.listed_at DESC';

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${PUBLIC_COLUMNS}, ${rank} AS rank
           FROM network_catalogue_entry e
          WHERE ${where.join(' AND ')}
          ORDER BY ${order}, e.id
          LIMIT ${arg(limit + 1)} OFFSET ${arg(offset)}`,
        params,
      );
      return rows;
    });
    const more = rows.length > limit;
    return {
      items: rows.slice(0, limit).map(toCourse),
      nextCursor: more && offset + limit <= MAX_OFFSET ? encodeCursor(offset + limit) : null,
    };
  }

  async course(slug: string, scope: BrandScope = null): Promise<MarketCourse> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, async (client) => {
      // On a white-label site another seller's course is not there at all.
      const { rows } = await client.query<Row>(
        `SELECT ${PUBLIC_COLUMNS} FROM network_catalogue_entry e
          WHERE e.status = 'listed' AND e.slug = $1 AND ($2::uuid IS NULL OR e.seller_tenant_id = $2)`,
        [slug, scope?.sellerTenantId ?? null],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such course.');
    return toCourse(row);
  }

  async categories(scope: BrandScope = null): Promise<MarketCategoryList> {
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      // Counted over what this site lists: a white-label site counts its own.
      const { rows } = await client.query<{ slug: string; name: string; course_count: string }>(
        `SELECT c.slug, c.name, count(e.id) AS course_count
           FROM market_category c
           LEFT JOIN network_catalogue_entry e
             ON e.tenant_id = c.tenant_id AND e.category_slug = c.slug AND e.status = 'listed'
            AND ($1::uuid IS NULL OR e.seller_tenant_id = $1)
          GROUP BY c.slug, c.name, c.ordinal
          ORDER BY c.ordinal, c.name`,
        [scope?.sellerTenantId ?? null],
      );
      return rows;
    });
    return { items: rows.map((r) => ({ slug: r.slug, name: r.name, courseCount: Number(r.course_count) })) };
  }

  /** A seller's page. Unknown, or with nothing on sale, is not found. */
  async creator(slug: string, scope: BrandScope = null): Promise<MarketCreator> {
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${PUBLIC_COLUMNS} FROM network_catalogue_entry e
          WHERE e.status = 'listed' AND e.seller_slug = $1 AND ($2::uuid IS NULL OR e.seller_tenant_id = $2)
          ORDER BY e.listed_at DESC, e.id
          LIMIT 50`,
        [slug, scope?.sellerTenantId ?? null],
      );
      return rows;
    });
    const first = rows[0];
    if (!first) throw new NotFoundException('No such creator.');
    const profile = await this.sellerProfile(tenantId, slug);
    return {
      name: first.seller_name,
      slug: first.seller_slug,
      courseCount: rows.length,
      courses: rows.map(toCourse),
      bio: profile?.bio ?? null,
      subjects: profile?.subjects ?? [],
      photoVersion: profile?.photo_key ? (profile.photo_updated_at?.toISOString() ?? 'current') : null,
    };
  }

  /**
   * A seller's photograph, for anybody (S4-API-25). Only for a seller with a
   * course on the shelf, and only an object under that seller's own tenant -
   * the row's key is checked against the seller before the store is opened.
   */
  async creatorPhoto(slug: string): Promise<ObjectStream> {
    const { tenantId } = await this.open.ids();
    const profile = await this.sellerProfile(tenantId, slug);
    if (!profile?.photo_key || tenantOf(profile.photo_key) !== profile.seller_tenant_id) {
      throw new NotFoundException('No photograph.');
    }
    const object = await this.files.open(profile.photo_key);
    if (!object) throw new NotFoundException('No photograph.');
    return object;
  }

  /** The public copy of a listed seller's profile, found by their slug. */
  private sellerProfile(
    openTenantId: string,
    slug: string,
  ): Promise<SellerProfileRow | undefined> {
    return this.db.withTenant(openTenantId, async (client) => {
      const { rows } = await client.query<SellerProfileRow>(
        `SELECT p.seller_tenant_id, p.bio, p.subjects, p.photo_key, p.photo_updated_at
           FROM market_seller_profile p
          WHERE p.seller_tenant_id = (
                  SELECT e.seller_tenant_id FROM network_catalogue_entry e
                   WHERE e.status = 'listed' AND e.seller_slug = $1
                   LIMIT 1)`,
        [slug],
      );
      return rows[0];
    });
  }
}

interface SellerProfileRow {
  seller_tenant_id: string;
  bio: string | null;
  subjects: string[];
  photo_key: string | null;
  photo_updated_at: Date | null;
}
