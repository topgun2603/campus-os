import { Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { withGst } from './orders.shared';
import { skuDetails, type SkuDetail } from './sku-detail.shared';

/**
 * What the marketplace storefront reads (S4-MKT-11, apps/market): the real
 * catalogue, in the shapes the storefront's pages already draw.
 *
 * Only an approved vendor's active SKUs, in the platform tenant, under its own
 * policy, as ShopService reads them. It serves the storefront rather than
 * replacing /v1/shop, which keeps its own documented shape.
 *
 * Nothing here is made up to fill a page. A product nobody has rated has a
 * rating of 0 and no reviews, a seller has no on-time figure until orders can
 * give it one, and "best sellers" is empty until something has sold. The pages
 * read 0 as "not known" and draw nothing. A seller's place, hours and shop
 * services arrive with S4-MKT-07, so until then every seller delivers, and no
 * seller appears on a map or as open.
 *
 * Facets and sorting are done here over the whole live list, capped at
 * LIVE_LIMIT. That is right for a catalogue this size and is the first thing
 * to move into SQL when it is not.
 */
const LIVE_LIMIT = 2000;
const PAGE_SIZE = 24;
const LOW_STOCK = 5;
/** Sits in apps/market/public: a product or seller with no photograph yet. */
const NO_PHOTO = { src: '/demo/no-photo.png', alt: '' };

/** The storefront's URL word for a category, where it differs from the API's. */
const TO_MARKET: Record<string, string> = { lab_science: 'lab' };
const FROM_MARKET: Record<string, string> = { lab: 'lab_science' };
const marketCategory = (c: string): string => TO_MARKET[c] ?? c;
const MARKET_CATEGORIES = ['lab', 'sports', 'furniture', 'stationery', 'uniforms', 'books', 'tech', 'housekeeping'];
const SELLER_KINDS: Record<string, string> = { uniforms: 'uniforms', books: 'books', stationery: 'stationery', sports: 'sports' };

const BANDS: Record<string, [number, number]> = {
  'under-199': [0, 199],
  'under-500': [0, 500],
  '500-2000': [500, 2000],
  '2000-10000': [2000, 10000],
  'over-10000': [10000, Number.POSITIVE_INFINITY],
};

const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function slugOf(name: string, id: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return words ? `${words}-${id}` : id;
}

/** The id at the end of a slug: the words may change with the name, and old links keep working. */
export const idOfSlug = (slug: string): string | null => UUID_AT_END.exec(slug)?.[1] ?? null;

interface Row {
  id: string;
  sku_code: string;
  name: string;
  category: string;
  hsn: string;
  gst_rate_bp: number;
  unit_price_paise: string;
  description: string | null;
  specifications: { name: string; value: string }[] | null;
  stock: number;
  created_at: Date;
  vendor_id: string;
  display_name: string;
  legal_name: string | null;
  gstin: string | null;
  categories: string[];
  state_name: string | null;
  vendor_created_at: Date;
}

const LIVE_SQL = `
  SELECT s.id, s.sku_code, s.name, s.category, s.hsn, s.gst_rate_bp, s.unit_price_paise, s.description,
         s.specifications, s.stock, s.created_at, s.vendor_id,
         v.display_name, v.legal_name, v.gstin, v.categories, v.created_at AS vendor_created_at,
         gst_state_name(v.state_code) AS state_name
    FROM vendor_sku s
    JOIN vendor v ON v.id = s.vendor_id
   WHERE v.kyc_state = 'approved' AND s.state = 'active'`;

type SellerRow = Pick<Row, 'vendor_id' | 'display_name' | 'legal_name' | 'gstin' | 'categories' | 'state_name' | 'vendor_created_at'>;

function sellerKind(categories: string[]): string {
  const only = categories.length === 1 ? SELLER_KINDS[categories[0] as string] : undefined;
  return only ?? 'maker';
}

function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** A stable colour for a seller, from its id. */
const paletteOf = (id: string): number => parseInt(id.slice(-2), 16) % 6;

function sellerRef(v: SellerRow) {
  return {
    slug: slugOf(v.display_name, v.vendor_id),
    name: v.display_name,
    kind: sellerKind(v.categories),
    area: '',
    city: '',
    state: v.state_name ?? '',
    pin: '',
    address: '',
    lat: 0,
    lng: 0,
    hours: { opens: 0, closes: 1440, closedOn: null },
    services: { delivery: true, pickup: false, cod: false },
    print: null,
    rating: 0,
    verified: true,
    initials: initialsOf(v.display_name),
    palette: paletteOf(v.vendor_id),
  };
}

function maskGstin(gstin: string | null): string {
  return gstin ? `${gstin.slice(0, 2)}••••••••••${gstin.slice(-3)}` : '';
}

const stockState = (n: number): 'in_stock' | 'low' | 'out' => (n <= 0 ? 'out' : n <= LOW_STOCK ? 'low' : 'in_stock');

const totalStock = (row: Row, d: SkuDetail): number => (d.variants.length ? d.variants.reduce((sum, v) => sum + v.stock, 0) : row.stock);

function tiersOf(row: Row, d: SkuDetail) {
  return [
    { minQty: 1, unitPricePaise: Number(row.unit_price_paise) },
    ...d.tiers.map((t) => ({ minQty: t.minQuantity, unitPricePaise: t.unitPricePaise })),
  ];
}

function imagesOf(d: SkuDetail, name: string) {
  const ordered = [...d.images].sort((a, b) => Number(b.cover) - Number(a.cover) || a.position - b.position);
  const images = ordered.map((i) => ({ src: i.path, alt: i.altText }));
  return images.length ? images : [{ ...NO_PHOTO, alt: `${name}, no photograph yet` }];
}

function summaryOf(row: Row, d: SkuDetail) {
  const tiers = tiersOf(row, d);
  const stock = totalStock(row, d);
  const base = Number(row.unit_price_paise);
  const lowest = Math.min(...tiers.map((t) => t.unitPricePaise));
  return {
    id: row.id,
    slug: slugOf(row.name, row.id),
    name: row.name,
    category: marketCategory(row.category),
    seller: sellerRef(row),
    images: imagesOf(d, row.name),
    pricePaise: base,
    bulkPricePaise: lowest < base ? lowest : null,
    // The API holds no list price, so no discount is ever claimed.
    mrpPaise: null,
    gstRateBp: row.gst_rate_bp,
    rating: 0,
    reviewCount: 0,
    badges: d.tiers.length ? ['bulk'] : [],
    stock: stockState(stock),
    audiences: ['school', 'parent'],
    minOrderQty: 1,
    unit: 'per piece',
    createdAt: row.created_at.toISOString(),
    sold: 0,
    nearest: null,
    shopCount: 0,
    quick: d.variants.length ? null : { variantId: row.id, stock, tiers, quoteAboveQty: null },
  };
}

const NONE: never[] = [];

function productOf(row: Row, d: SkuDetail) {
  const base = summaryOf(row, d);
  const axis = (name: string, values: (string | null)[]) => {
    const unique = [...new Set(values.filter((v): v is string => Boolean(v)))];
    return unique.length ? [{ name, values: unique.map((value) => ({ value })) }] : [];
  };
  const variants = d.variants.length
    ? d.variants.map((v) => ({
        id: v.id,
        sku: row.sku_code,
        options: { ...(v.size ? { Size: v.size } : {}), ...(v.colour ? { Colour: v.colour } : {}) },
        stock: v.stock,
      }))
    : [{ id: row.id, sku: row.sku_code, options: {}, stock: row.stock }];
  const tiers = tiersOf(row, d);
  return {
    ...base,
    tagline: '',
    description: (row.description ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
    highlights: NONE,
    specs: (row.specifications ?? []).map((s) => ({ label: s.name, value: s.value })),
    inTheBox: NONE,
    axes: [...axis('Size', d.variants.map((v) => v.size)), ...axis('Colour', d.variants.map((v) => v.colour))],
    variants,
    tiers,
    hsn: row.hsn,
    quoteAboveQty: null,
    dispatchDays: 0,
    shipsFromPin: '',
    warranty: null,
    returns: '',
    offers: [{ seller: base.seller, tiers, stock: totalStock(row, d), km: null, isMaker: true }],
  };
}

function sellerOf(v: SellerRow) {
  return {
    ...sellerRef(v),
    legalName: v.legal_name ?? v.display_name,
    gstinMasked: maskGstin(v.gstin),
    since: 0,
    tagline: '',
    about: NONE,
    categories: v.categories.map(marketCategory),
    reviews: 0,
    ordersServed: 0,
    onTimePct: 0,
    responseHours: 0,
    banner: { ...NO_PHOTO, alt: '' },
  };
}

export interface MarketProductQuery {
  q?: string | undefined;
  category?: string | undefined;
  seller?: string | undefined;
  price?: string | undefined;
  stock?: string | undefined;
  bulk?: string | undefined;
  sort?: string | undefined;
  page?: string | undefined;
}

const withTotal = (row: Row): number => withGst(Number(row.unit_price_paise), row.gst_rate_bp);

@Injectable()
export class MarketShopService {
  constructor(private readonly db: DatabaseService) {}

  private async inPlatform<T>(run: (client: PoolClient) => Promise<T>, empty: T): Promise<T> {
    const platformId = await this.db.platformTenantId();
    return platformId ? this.db.withTenant(platformId, run) : empty;
  }

  private async live(client: PoolClient): Promise<Row[]> {
    const { rows } = await client.query<Row>(`${LIVE_SQL} ORDER BY s.created_at DESC, s.id LIMIT ${LIVE_LIMIT}`);
    return rows;
  }

  private async detailsOf(client: PoolClient, rows: Row[]): Promise<Map<string, SkuDetail>> {
    const pricing = new Map(rows.map((r) => [r.id, { unitPricePaise: Number(r.unit_price_paise), gstRateBp: r.gst_rate_bp }]));
    return skuDetails(client, pricing, (skuId, imageId) => `/p/${skuId}/${imageId}`);
  }

  async products(query: MarketProductQuery) {
    const emptyFacets = { category: [], seller: [], price: { min: 0, max: 0 } };
    return this.inPlatform(async (client) => {
      const all = await this.live(client);
      const details = await this.detailsOf(client, all);
      const detail = (r: Row): SkuDetail => details.get(r.id) ?? { images: [], variants: [], tiers: [] };
      const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const text = all.filter((r) => {
        const hay = `${r.name} ${r.description ?? ''} ${r.display_name} ${r.sku_code} ${marketCategory(r.category)}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      const category = query.category ? (FROM_MARKET[query.category] ?? query.category) : null;
      const inCategory = text.filter((r) => !category || r.category === category);
      const band = query.price ? BANDS[query.price] : undefined;
      const sellerId = query.seller ? idOfSlug(query.seller) : null;
      const filtered = inCategory.filter((r) => {
        const rupees = withTotal(r) / 100;
        return (
          (!query.seller || r.vendor_id === sellerId) &&
          (!band || (rupees >= band[0] && rupees < band[1])) &&
          (query.stock !== '1' || totalStock(r, detail(r)) > 0) &&
          (query.bulk !== '1' || detail(r).tiers.length > 0)
        );
      });
      const sorted = [...filtered];
      if (query.sort === 'price-asc') sorted.sort((a, b) => Number(a.unit_price_paise) - Number(b.unit_price_paise));
      else if (query.sort === 'price-desc') sorted.sort((a, b) => Number(b.unit_price_paise) - Number(a.unit_price_paise));
      // Everything else is newest first: nothing here has sales, ratings or a list price to sort by yet.

      const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
      const asked = Number.parseInt(query.page ?? '1', 10);
      const page = Math.min(Number.isInteger(asked) && asked > 0 ? asked : 1, pages);
      const count = (values: string[]) => {
        const counts = new Map<string, number>();
        for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
        return counts;
      };
      const sellerNames = new Map(inCategory.map((r) => [slugOf(r.display_name, r.vendor_id), r.display_name]));
      const totals = inCategory.map((r) => withTotal(r) / 100);
      return {
        items: sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((r) => summaryOf(r, detail(r))),
        total: sorted.length,
        page,
        pages,
        facets: {
          category: [...count(text.map((r) => marketCategory(r.category)))].map(([value, n]) => ({ value, label: value, count: n })).sort((a, b) => b.count - a.count),
          seller: [...count(inCategory.map((r) => slugOf(r.display_name, r.vendor_id)))].map(([value, n]) => ({ value, label: sellerNames.get(value) ?? value, count: n })).sort((a, b) => b.count - a.count),
          price: { min: totals.length ? Math.floor(Math.min(...totals)) : 0, max: totals.length ? Math.ceil(Math.max(...totals)) : 0 },
        },
      };
    }, { items: [], total: 0, page: 1, pages: 1, facets: emptyFacets });
  }

  async product(slug: string) {
    const id = idOfSlug(slug);
    if (!id) throw new NotFoundException('No such product.');
    const found = await this.inPlatform(async (client) => {
      const { rows } = await client.query<Row>(`${LIVE_SQL} AND s.id = $1`, [id]);
      const row = rows[0];
      if (!row) return null;
      const details = await this.detailsOf(client, [row]);
      return productOf(row, details.get(row.id) ?? { images: [], variants: [], tiers: [] });
    }, null);
    if (!found) throw new NotFoundException('No such product.');
    return found;
  }

  async seller(slug: string) {
    const id = idOfSlug(slug);
    if (!id) throw new NotFoundException('No such seller.');
    const found = await this.inPlatform(async (client) => {
      const { rows: vendors } = await client.query<SellerRow>(
        `SELECT v.id AS vendor_id, v.display_name, v.legal_name, v.gstin, v.categories, v.created_at AS vendor_created_at,
                gst_state_name(v.state_code) AS state_name
           FROM vendor v WHERE v.id = $1 AND v.kyc_state = 'approved'`,
        [id],
      );
      const vendor = vendors[0];
      if (!vendor) return null;
      const { rows } = await client.query<Row>(`${LIVE_SQL} AND s.vendor_id = $1 ORDER BY s.created_at DESC, s.id`, [id]);
      const details = await this.detailsOf(client, rows);
      return { ...sellerOf(vendor), products: rows.map((r) => summaryOf(r, details.get(r.id) ?? { images: [], variants: [], tiers: [] })) };
    }, null);
    if (!found) throw new NotFoundException('No such seller.');
    return found;
  }

  /** Sellers as the shops page draws them. None has a place until S4-MKT-07, so the map has no pins. */
  async sellers(query: { q?: string | undefined; kind?: string | undefined; open?: string | undefined; within?: string | undefined; page?: string | undefined }) {
    const PAGE = 12;
    return this.inPlatform(async (client) => {
      const { rows } = await client.query<SellerRow & { count: number }>(
        `SELECT v.id AS vendor_id, v.display_name, v.legal_name, v.gstin, v.categories, v.created_at AS vendor_created_at,
                gst_state_name(v.state_code) AS state_name,
                (SELECT count(*)::int FROM vendor_sku s WHERE s.vendor_id = v.id AND s.state = 'active') AS count
           FROM vendor v WHERE v.kyc_state = 'approved' ORDER BY v.display_name, v.id`,
      );
      const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      // No seller is known to be within a distance, or open, until it has a place and hours.
      const inScope = query.open === '1' || query.within ? [] : rows.filter((r) => words.every((w) => r.display_name.toLowerCase().includes(w)));
      const filtered = inScope.filter((r) => !query.kind || sellerKind(r.categories) === query.kind);
      const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
      const asked = Number.parseInt(query.page ?? '1', 10);
      const page = Math.min(Number.isInteger(asked) && asked > 0 ? asked : 1, pages);
      const kinds = new Map<string, number>();
      for (const r of inScope) kinds.set(sellerKind(r.categories), (kinds.get(sellerKind(r.categories)) ?? 0) + 1);
      return {
        items: filtered.slice((page - 1) * PAGE, page * PAGE).map((r) => ({ ...sellerOf(r), km: null, open: false, count: r.count })),
        pins: [],
        total: filtered.length,
        page,
        pages,
        kinds: [...kinds].map(([value, count]) => ({ value, label: value, count })),
      };
    }, { items: [], pins: [], total: 0, page: 1, pages: 1, kinds: [] });
  }

  async home() {
    const nothing = {
      collections: [],
      bestSellers: [],
      newArrivals: [],
      topSellers: [],
      categoryCounts: Object.fromEntries(MARKET_CATEGORIES.map((c) => [c, 0])),
      deals: [],
      underBudget: [],
      rails: [],
      nearbyShops: [],
      printFromPaise: 0,
      stats: { sellers: 0, products: 0, schools: 0 },
    };
    return this.inPlatform(async (client) => {
      const all = await this.live(client);
      const details = await this.detailsOf(client, all);
      const card = (r: Row) => summaryOf(r, details.get(r.id) ?? { images: [], variants: [], tiers: [] });
      const inStock = all.filter((r) => totalStock(r, details.get(r.id) ?? { images: [], variants: [], tiers: [] }) > 0);
      const bySeller = new Map<string, { row: Row; n: number }>();
      for (const r of all) bySeller.set(r.vendor_id, { row: r, n: (bySeller.get(r.vendor_id)?.n ?? 0) + 1 });
      const counts = Object.fromEntries(MARKET_CATEGORIES.map((c) => [c, all.filter((r) => marketCategory(r.category) === c).length]));
      return {
        ...nothing,
        newArrivals: all.slice(0, 8).map(card),
        topSellers: [...bySeller.values()]
          .sort((a, b) => b.n - a.n)
          .slice(0, 6)
          .map(({ row }) => ({ ...sellerRef(row), tagline: '', ordersServed: 0, banner: { ...NO_PHOTO, alt: '' } })),
        categoryCounts: counts,
        underBudget: inStock.filter((r) => withTotal(r) < 50000).slice(0, 10).map(card),
        rails: ['stationery', 'uniforms', 'books', 'sports']
          .map((category) => ({ category, items: inStock.filter((r) => marketCategory(r.category) === category).slice(0, 10).map(card) }))
          .filter((rail) => rail.items.length >= 4),
        stats: { sellers: bySeller.size, products: all.length, schools: 0 },
      };
    }, nothing);
  }
}
