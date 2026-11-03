import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { FileStore, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import { CATEGORIES } from './marketplace.dto';
import type {
  Category,
  ShopImage,
  ShopPriceBand,
  ShopProduct,
  ShopProductPage,
  ShopProductSummary,
  ShopProductsQuery,
  SkuImage,
} from './marketplace.dto';
import { withGst } from './orders.shared';
import { skuDetails, specificationsOf, totalStock } from './sku-detail.shared';
import type { SkuDetail } from './sku-detail.shared';

/** Price bands for the storefront's facet, in paise with GST: under ₹500, to ₹2,000, ₹10,000, ₹50,000, over. */
const BANDS: ReadonlyArray<[number, number | null]> = [
  [0, 50_000],
  [50_000, 200_000],
  [200_000, 1_000_000],
  [1_000_000, 5_000_000],
  [5_000_000, null],
];

/** The shopper's path to a product photograph. */
export function shopImagePath(skuId: string, imageId: string): string {
  return `/v1/shop/products/${skuId}/images/${imageId}`;
}

/**
 * The open storefront's catalogue (S4-MKT-05): what anybody may browse
 * without signing in.
 *
 * Only an approved vendor's active SKUs, read in the platform tenant where
 * they live, in a transaction scoped to it - so a suspended vendor's products
 * leave the shop on the next read, and nothing of a school's or a buyer's is
 * anywhere in reach. A shopper is given the product, its price with GST, its
 * photographs, its variants and tiers, and the seller's shop name. Not the
 * seller's legal name, GSTIN, contact or bank; not the stock count (whether
 * it is in stock is enough); not the storage key of a photograph.
 *
 * Price filters and facets are on the base unit price with GST, as the
 * product card shows it.
 */
@Injectable()
export class ShopService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  async products(query: ShopProductsQuery): Promise<ShopProductPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 24;
    const empty: ShopProductPage = {
      items: [],
      total: 0,
      page,
      pageSize,
      facets: {
        categories: CATEGORIES.map((category) => ({ category, count: 0 })),
        price: { minPaise: null, maxPaise: null, bands: BANDS.map(([min, max]) => ({ minPaise: min, maxPaise: max, count: 0 })) },
      },
    };
    const platformId = await this.db.platformTenantId();
    if (!platformId) return empty;

    const words = query.q?.trim() ? `%${query.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    // $1 words, $2 category, $3 lowest, $4 highest.
    const params = [words, query.category ?? null, query.minPricePaise ?? null, query.maxPricePaise ?? null];
    const inCategory = '($2::text IS NULL OR category = $2::text)';
    const inPrice = '($3::bigint IS NULL OR total_paise >= $3::bigint) AND ($4::bigint IS NULL OR total_paise <= $4::bigint)';
    const order = {
      newest: 'created_at DESC, id',
      price_asc: 'total_paise, name, id',
      price_desc: 'total_paise DESC, name, id',
      name: 'name, id',
    }[query.sort ?? 'newest'];

    return this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<LiveRow & { total: string }>(
        `${LIVE}
         SELECT *, count(*) OVER () AS total FROM live
          WHERE ${inCategory} AND ${inPrice}
          ORDER BY ${order}
          LIMIT $5 OFFSET $6`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      const { rows: categories } = await client.query<{ category: Category; n: number }>(
        `${LIVE} SELECT category, count(*)::int AS n FROM live
          WHERE ($2::bigint IS NULL OR total_paise >= $2::bigint) AND ($3::bigint IS NULL OR total_paise <= $3::bigint)
          GROUP BY category`,
        [words, query.minPricePaise ?? null, query.maxPricePaise ?? null],
      );
      const { rows: prices } = await client.query<Record<string, string | number | null>>(
        `${LIVE}
         SELECT min(total_paise) AS lo, max(total_paise) AS hi,
                ${BANDS.map(
                  ([min, max], i) =>
                    `count(*) FILTER (WHERE total_paise >= ${min}${max === null ? '' : ` AND total_paise < ${max}`})::int AS b${i}`,
                ).join(', ')}
           FROM live WHERE ${inCategory}`,
        [words, query.category ?? null],
      );
      const counts = new Map(categories.map((c) => [c.category, c.n]));
      const price = prices[0] ?? {};
      const details = await this.details(client, rows);
      return {
        items: rows.map((r) => summary(r, details.get(r.id) ?? none())),
        total: rows[0] ? Number(rows[0].total) : 0,
        page,
        pageSize,
        facets: {
          categories: CATEGORIES.map((category) => ({ category, count: counts.get(category) ?? 0 })),
          price: {
            minPaise: price['lo'] == null ? null : Number(price['lo']),
            maxPaise: price['hi'] == null ? null : Number(price['hi']),
            bands: BANDS.map(
              ([min, max], i): ShopPriceBand => ({ minPaise: min, maxPaise: max, count: Number(price[`b${i}`] ?? 0) }),
            ),
          },
        },
      };
    });
  }

  async product(id: string): Promise<ShopProduct> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new NotFoundException('No such product.');
    return this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<LiveRow>(`${LIVE} SELECT * FROM live WHERE id = $2`, [null, id]);
      const row = rows[0];
      // A retired SKU, an unapproved or suspended seller's, and an id naming nothing are one answer.
      if (!row) throw new NotFoundException('No such product.');
      const detail = (await this.details(client, rows)).get(row.id) ?? none();
      return {
        ...summary(row, detail),
        description: row.description,
        specifications: specificationsOf(row.specifications),
        images: detail.images.map(shopImage),
        variants: detail.variants.map((v) => ({
          id: v.id,
          size: v.size,
          colour: v.colour,
          unitPricePaise: v.effectiveUnitPricePaise,
          unitTotalPaise: v.unitTotalPaise,
          inStock: v.stock > 0,
        })),
        tiers: detail.tiers,
      };
    });
  }

  /** A live product's photograph. Anything else - a hidden product's included - is not found. */
  async image(productId: string, imageId: string): Promise<ObjectStream> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new NotFoundException('No such photograph.');
    const key = await this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<{ object_key: string }>(
        `SELECT i.object_key
           FROM vendor_sku_image i
           JOIN vendor_sku s ON s.id = i.sku_id AND s.vendor_id = i.vendor_id
           JOIN vendor v ON v.id = s.vendor_id
          WHERE i.id = $1 AND i.sku_id = $2 AND s.state = 'active' AND v.kyc_state = 'approved'`,
        [imageId, productId],
      );
      return rows[0]?.object_key ?? null;
    });
    if (!key || tenantOf(key) !== platformId) throw new NotFoundException('No such photograph.');
    const object = await this.files.open(key);
    if (!object) throw new NotFoundException('No such photograph.');
    return object;
  }

  private details(client: PoolClient, rows: LiveRow[]): Promise<Map<string, SkuDetail>> {
    return skuDetails(
      client,
      new Map(rows.map((r) => [r.id, { unitPricePaise: Number(r.unit_price_paise), gstRateBp: r.gst_rate_bp }])),
      shopImagePath,
    );
  }
}

/**
 * What is on sale: an approved vendor's active SKUs, with the unit price with
 * GST worked as an invoice works it (withGst). $1 is the search words, as an
 * ILIKE pattern, or null.
 */
const LIVE = `WITH live AS (
  SELECT s.id, s.sku_code, s.name, s.category, s.vendor_id, v.display_name AS seller_name, s.gst_rate_bp,
         s.unit_price_paise, s.description, s.specifications, s.stock, s.created_at,
         s.unit_price_paise + (s.unit_price_paise * s.gst_rate_bp + 5000) / 10000 AS total_paise
    FROM vendor_sku s
    JOIN vendor v ON v.id = s.vendor_id
   WHERE v.kyc_state = 'approved'
     AND s.state = 'active'
     AND ($1::text IS NULL OR s.name ILIKE $1::text OR s.description ILIKE $1::text
          OR v.display_name ILIKE $1::text OR s.sku_code ILIKE $1::text)
)`;

interface LiveRow {
  id: string;
  sku_code: string;
  name: string;
  category: Category;
  vendor_id: string;
  seller_name: string;
  gst_rate_bp: number;
  unit_price_paise: string;
  description: string | null;
  specifications: unknown;
  stock: number;
  created_at: Date;
  total_paise: string;
}

function none(): SkuDetail {
  return { images: [], variants: [], tiers: [] };
}

function shopImage(image: SkuImage): ShopImage {
  return { id: image.id, altText: image.altText, width: image.width, height: image.height, path: image.path };
}

function summary(row: LiveRow, detail: SkuDetail): ShopProductSummary {
  const base = Number(row.unit_price_paise);
  const cover = detail.images.find((i) => i.cover) ?? detail.images[0];
  const totals = [
    withGst(base, row.gst_rate_bp),
    ...detail.variants.map((v) => v.unitTotalPaise),
    ...detail.tiers.map((t) => t.unitTotalPaise),
  ];
  return {
    id: row.id,
    skuCode: row.sku_code,
    name: row.name,
    category: row.category,
    sellerId: row.vendor_id,
    sellerName: row.seller_name,
    gstRateBp: row.gst_rate_bp,
    unitPricePaise: base,
    unitTotalPaise: withGst(base, row.gst_rate_bp),
    fromUnitTotalPaise: Math.min(...totals),
    cover: cover ? shopImage(cover) : null,
    inStock: totalStock(row.stock, detail) > 0,
    variantCount: detail.variants.length,
    hasBulkPricing: detail.tiers.length > 0,
  };
}
