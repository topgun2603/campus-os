/**
 * The marketplace storefront's data, as the site reads it (S4-PUB-30).
 *
 * Shaped like the catalogue API that S4-MKT-05 (product detail) and S4-MKT-06
 * (school checkout) will build, and on the shapes the marketplace already
 * serves (services/api/src/marketplace/marketplace.dto.ts): money in whole
 * paise, the taxable unit price apart from its GST rate in basis points, the
 * HSN on every product, and an order split into one part per seller, each
 * with its own escrow state (ADR-0022).
 *
 * Until that API exists, `MARKET_DEMO=1` answers every read from the typed
 * fixture in ./fixtures, and the layout shows a "Demo data" badge. Without it,
 * every read goes to API_URL and the pages draw their honest error and empty
 * states. S4-MKT-05 deletes the fixture and the switch; nothing above this
 * file changes.
 *
 * A read never throws: it returns one of the states a screen draws, so a page
 * cannot forget the API being down.
 */
import { fixtureBuyer, fixtureOrders, fixtureProducts, fixtureSellers, toSummary } from './fixtures/index.ts';
import { EDITORIAL } from './fixtures/photos.ts';

// ------------------------------------------------------------------ types

export const CATEGORIES = ['lab', 'sports', 'furniture', 'stationery', 'uniforms', 'books', 'tech', 'housekeeping'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Who a product is offered to: a school buying for itself, a parent in the school store, or both. */
export type Audience = 'school' | 'parent';

export interface Image {
  src: string;
  alt: string;
}

export interface SellerRef {
  slug: string;
  name: string;
  city: string;
  state: string;
  rating: number;
  /** KYC approved by the platform (ADR-0022). Only verified sellers are listed at all. */
  verified: boolean;
  initials: string;
  palette: number;
}

/** A taxable unit price from a quantity up. Every product has a tier from 1 (or its minimum order). */
export interface PriceTier {
  minQty: number;
  unitPricePaise: number;
}

export interface VariantAxis {
  name: string;
  values: { value: string; swatch?: string }[];
}

export interface Variant {
  id: string;
  sku: string;
  /** Axis name to value, e.g. { Size: '32', Colour: 'Navy' }. */
  options: Record<string, string>;
  stock: number;
}

export type StockState = 'in_stock' | 'low' | 'out';

export type ProductBadge = 'bestseller' | 'new' | 'bulk' | 'school-store';

export interface ProductSummary {
  id: string;
  slug: string;
  name: string;
  category: Category;
  seller: SellerRef;
  /** The first two: the card shows the second on hover. */
  images: Image[];
  /** The taxable unit price at the smallest quantity. */
  pricePaise: number;
  /** The lowest tier's taxable unit price, when bulk is cheaper. */
  bulkPricePaise: number | null;
  mrpPaise: number | null;
  gstRateBp: number;
  rating: number;
  reviewCount: number;
  badges: ProductBadge[];
  stock: StockState;
  audiences: Audience[];
  minOrderQty: number;
  /** "per piece", "per set of 10". */
  unit: string;
  createdAt: string;
  sold: number;
}

export interface Product extends ProductSummary {
  tagline: string;
  description: string[];
  highlights: string[];
  specs: { label: string; value: string }[];
  inTheBox: string[];
  axes: VariantAxis[];
  variants: Variant[];
  tiers: PriceTier[];
  hsn: string;
  quoteAboveQty: number | null;
  dispatchDays: number;
  shipsFromPin: string;
  warranty: string | null;
  returns: string;
}

export interface Seller extends SellerRef {
  legalName: string;
  gstinMasked: string;
  since: number;
  tagline: string;
  about: string[];
  categories: Category[];
  reviews: number;
  ordersServed: number;
  onTimePct: number;
  responseHours: number;
  banner: Image;
  products: ProductSummary[];
}

export interface Facet {
  value: string;
  label: string;
  count: number;
}

export interface ProductFacets {
  category: Facet[];
  seller: Facet[];
  /** Rupees incl. GST, for the price bands. */
  price: { min: number; max: number };
}

export interface ProductPage {
  items: ProductSummary[];
  total: number;
  page: number;
  pages: number;
  facets: ProductFacets;
}

export interface Collection {
  slug: 'science-lab' | 'sports-day' | 'new-academic-year';
  title: string;
  blurb: string;
  image: Image;
  products: ProductSummary[];
}

export interface HomeFeed {
  collections: Collection[];
  bestSellers: ProductSummary[];
  newArrivals: ProductSummary[];
  topSellers: (SellerRef & { tagline: string; ordersServed: number; banner: Image })[];
  categoryCounts: Record<Category, number>;
  stats: { sellers: number; products: number; schools: number };
}

// ------------------------------------------------------------------ buyers

export interface Campus {
  id: string;
  name: string;
  address: string;
  city: string;
  pin: string;
  stateCode: string;
}

export interface SchoolBuyer {
  kind: 'school';
  name: string;
  role: string;
  email: string;
  school: { name: string; legalName: string; gstin: string; stateCode: string };
  campuses: Campus[];
  /** A role_grant cell on marketplace_orders (W). Without it the buyer can browse, not buy. */
  canPurchase: boolean;
}

export interface Child {
  id: string;
  name: string;
  className: string;
  campusId: string;
}

export interface ParentBuyer {
  kind: 'parent';
  name: string;
  phone: string;
  school: { name: string; slug: string };
  campuses: Campus[];
  children: Child[];
}

export type Buyer = SchoolBuyer | ParentBuyer;

// ------------------------------------------------------------------ orders

export const ORDER_STATUSES = ['quote_requested', 'pending_payment', 'paid', 'accepted', 'shipped', 'delivered', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type EscrowState = 'awaiting_payment' | 'held' | 'released' | 'settled' | 'reversed';

export interface OrderLine {
  slug: string;
  skuCode: string;
  description: string;
  variantLabel: string | null;
  hsn: string;
  image: Image;
  quantity: number;
  unitPricePaise: number;
  taxablePaise: number;
  gstRateBp: number;
  gstPaise: number;
  totalPaise: number;
}

/** One seller's part of an order: the vendor is the supplier on its tax invoice (ADR-0022). */
export interface OrderPart {
  id: string;
  seller: SellerRef;
  supplierGstinMasked: string;
  supplyType: 'intra_state' | 'inter_state';
  status: OrderStatus;
  escrowState: EscrowState;
  lines: OrderLine[];
  taxablePaise: number;
  gstPaise: number;
  deliveryPaise: number;
  totalPaise: number;
  expectedBy: string | null;
}

export interface ShipTo {
  name: string;
  phone: string;
  address: string;
  pincode: string;
  campusName: string | null;
}

export interface Order {
  id: string;
  number: string;
  buyerKind: Buyer['kind'];
  placedAt: string;
  status: OrderStatus;
  isQuote: boolean;
  poNumber: string | null;
  buyerGstin: string | null;
  forChild: { name: string; className: string } | null;
  shipTo: ShipTo;
  parts: OrderPart[];
  taxablePaise: number;
  gstPaise: number;
  deliveryPaise: number;
  totalPaise: number;
  paymentMethod: string;
}

/**
 * What a read came back as. `noPermission` is a 401 or 403: a signed-out
 * visitor asking for orders, a parent opening an item their school does not
 * stock, or a school account without the purchase permission.
 */
export type Loaded<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'notFound' }
  | { kind: 'noPermission' }
  | { kind: 'error'; reason: 'unreachable' | 'busy' | 'server' | 'invalid' };

export type FetchLike = (input: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>;

export interface ApiOptions {
  /** The API base. From API_URL, never a literal in a page. */
  baseUrl?: string;
  fetch?: FetchLike;
  revalidate?: number;
  timeoutMs?: number;
  /** Answer from the fixture. Defaults to MARKET_DEMO=1. */
  demo?: boolean;
  /** Whose catalogue: a parent sees their school's store, everyone else the whole market. */
  audience?: Audience;
  now?: number;
}

export const apiBase = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

/** Whether this server answers from the demo fixture instead of the API. */
export const isDemo = (opts: ApiOptions = {}): boolean => opts.demo ?? process.env['MARKET_DEMO'] === '1';

/** An HTTP status as the screen state it draws. */
export function stateOf<T>(status: number): Loaded<T> | null {
  if (status === 404) return { kind: 'notFound' };
  if (status === 401 || status === 403) return { kind: 'noPermission' };
  if (status === 429) return { kind: 'error', reason: 'busy' };
  if (status === 400 || status === 422) return { kind: 'error', reason: 'invalid' };
  if (status < 200 || status >= 300) return { kind: 'error', reason: 'server' };
  return null;
}

export async function read<T>(path: string, opts: ApiOptions = {}, bearer?: string): Promise<Loaded<T>> {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (bearer) headers['authorization'] = `Bearer ${bearer}`;
    response = await doFetch(`${opts.baseUrl ?? apiBase()}${path}`, {
      headers,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 6000),
      ...(bearer ? { cache: 'no-store' as const } : { next: { revalidate: opts.revalidate ?? 60 } }),
    });
  } catch {
    return { kind: 'error', reason: 'unreachable' };
  }
  const refused = stateOf<T>(response.status);
  if (refused) return refused;
  try {
    return { kind: 'ok', data: (await response.json()) as T };
  } catch {
    return { kind: 'error', reason: 'server' };
  }
}

// -------------------------------------------------------------- the query

export const SORTS = ['featured', 'price-asc', 'price-desc', 'newest', 'rating'] as const;
export type Sort = (typeof SORTS)[number];

export const PRICE_BANDS = {
  'under-500': { label: 'Under ₹500', min: 0, max: 500 },
  '500-2000': { label: '₹500 – ₹2,000', min: 500, max: 2000 },
  '2000-10000': { label: '₹2,000 – ₹10,000', min: 2000, max: 10000 },
  'over-10000': { label: 'Over ₹10,000', min: 10000, max: Number.POSITIVE_INFINITY },
} as const;
export type PriceBand = keyof typeof PRICE_BANDS;

export interface ProductQuery {
  q: string;
  category: Category | null;
  seller: string | null;
  price: PriceBand | null;
  inStock: boolean;
  bulk: boolean;
  sort: Sort;
  page: number;
}

export const EMPTY_QUERY: ProductQuery = { q: '', category: null, seller: null, price: null, inStock: false, bulk: false, sort: 'featured', page: 1 };

export const PAGE_SIZE = 12;

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? '')).trim();
const pick = <T extends string>(list: readonly T[], v: string): T | null => ((list as readonly string[]).includes(v) ? (v as T) : null);

/**
 * The URL's search parameters, made safe. Anything the API would refuse is
 * dropped here rather than sent, so a hand-edited link shows results instead
 * of an error page.
 */
export function parseProductQuery(params: Record<string, string | string[] | undefined>, category: Category | null = null): ProductQuery {
  const q = one(params['q'])
    .replace(/[^\p{L}\p{N} .&'/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const seller = one(params['seller']);
  const price = one(params['price']);
  const page = Number.parseInt(one(params['page']), 10);
  return {
    q,
    category: category ?? pick(CATEGORIES, one(params['category'])),
    seller: SLUG_RE.test(seller) && seller.length <= 60 ? seller : null,
    price: Object.hasOwn(PRICE_BANDS, price) ? (price as PriceBand) : null,
    inStock: one(params['stock']) === '1',
    bulk: one(params['bulk']) === '1',
    sort: pick(SORTS, one(params['sort'])) ?? 'featured',
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
  };
}

function toParams(query: ProductQuery, withCategory: boolean): URLSearchParams {
  const out = new URLSearchParams();
  if (query.q) out.set('q', query.q);
  if (withCategory && query.category) out.set('category', query.category);
  if (query.seller) out.set('seller', query.seller);
  if (query.price) out.set('price', query.price);
  if (query.inStock) out.set('stock', '1');
  if (query.bulk) out.set('bulk', '1');
  if (query.sort !== 'featured') out.set('sort', query.sort);
  if (query.page > 1) out.set('page', String(query.page));
  return out;
}

/** The query string the API takes. */
export function apiProductParams(query: ProductQuery, audience: Audience | undefined): URLSearchParams {
  const out = toParams(query, true);
  out.set('limit', String(PAGE_SIZE));
  if (audience) out.set('audience', audience);
  return out;
}

/**
 * The site's own link for a listing, with filters changed. `null` removes one;
 * any change but the page resets to page one. A category has its own path.
 */
export function listingHref(query: ProductQuery, change: Partial<ProductQuery> = {}): string {
  const next: ProductQuery = { ...query, page: 1, ...change };
  const path = next.category && !next.q ? `/c/${next.category}` : '/search';
  const s = toParams(next, path === '/search').toString();
  return s ? `${path}?${s}` : path;
}

export const activeFilterCount = (q: ProductQuery): number =>
  [q.seller, q.price, q.inStock || null, q.bulk || null, q.q && q.category ? q.category : null].filter((v) => v !== null && v !== '').length;

// --------------------------------------------------------- fixture search

const visibleTo = (audience: Audience | undefined) => (p: ProductSummary) => !audience || p.audiences.includes(audience);

const priceWithGst = (p: ProductSummary) => (p.pricePaise + Math.floor((p.pricePaise * p.gstRateBp + 5000) / 10000)) / 100;

function matches(p: Product, words: string[]): boolean {
  if (words.length === 0) return true;
  const hay = `${p.name} ${p.tagline} ${p.category} ${p.seller.name} ${p.specs.map((s) => s.value).join(' ')} ${p.axes.flatMap((a) => a.values.map((v) => v.value)).join(' ')}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function facetOf(items: ProductSummary[], key: (p: ProductSummary) => string, label: (v: string) => string): Facet[] {
  const counts = new Map<string, number>();
  for (const p of items) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => ({ value, count, label: label(value) })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function searchFixture(query: ProductQuery, audience: Audience | undefined, now: number): ProductPage {
  const all = fixtureProducts(now).filter(visibleTo(audience));
  const words = query.q.toLowerCase().split(' ').filter(Boolean);
  const textHit = all.filter((p) => matches(p, words));
  const inCategory = textHit.filter((p) => !query.category || p.category === query.category);
  const sellerName = new Map(fixtureSellers().map((s) => [s.slug, s.name]));
  const band = query.price ? PRICE_BANDS[query.price] : null;
  const filtered = inCategory.filter(
    (p) =>
      (!query.seller || p.seller.slug === query.seller) &&
      (!band || (priceWithGst(p) >= band.min && priceWithGst(p) < band.max)) &&
      (!query.inStock || p.stock !== 'out') &&
      (!query.bulk || p.bulkPricePaise !== null),
  );
  const sorted = [...filtered];
  switch (query.sort) {
    case 'price-asc':
      sorted.sort((a, b) => a.pricePaise - b.pricePaise);
      break;
    case 'price-desc':
      sorted.sort((a, b) => b.pricePaise - a.pricePaise);
      break;
    case 'newest':
      sorted.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      break;
    case 'rating':
      sorted.sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount);
      break;
    default:
      sorted.sort((a, b) => b.sold - a.sold);
  }
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(query.page, pages);
  const prices = inCategory.map(priceWithGst);
  return {
    items: sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(toSummary),
    total: sorted.length,
    page,
    pages,
    facets: {
      category: facetOf(textHit, (p) => p.category, (v) => v),
      seller: facetOf(inCategory, (p) => p.seller.slug, (v) => sellerName.get(v) ?? v),
      price: { min: prices.length ? Math.floor(Math.min(...prices)) : 0, max: prices.length ? Math.ceil(Math.max(...prices)) : 0 },
    },
  };
}

// ------------------------------------------------------------------ reads

export function listProducts(query: ProductQuery, opts: ApiOptions = {}): Promise<Loaded<ProductPage>> {
  if (isDemo(opts)) return Promise.resolve({ kind: 'ok', data: searchFixture(query, opts.audience, opts.now ?? Date.now()) });
  return read<ProductPage>(`/v1/market/products?${apiProductParams(query, opts.audience).toString()}`, opts);
}

export function getProduct(slug: string, opts: ApiOptions = {}): Promise<Loaded<Product>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  if (isDemo(opts)) {
    const p = fixtureProducts(opts.now ?? Date.now()).find((x) => x.slug === slug);
    if (!p) return Promise.resolve({ kind: 'notFound' });
    if (!visibleTo(opts.audience)(p)) return Promise.resolve({ kind: 'noPermission' });
    return Promise.resolve({ kind: 'ok', data: p });
  }
  const audience = opts.audience ? `?audience=${opts.audience}` : '';
  return read<Product>(`/v1/market/products/${encodeURIComponent(slug)}${audience}`, opts);
}

export function getSeller(slug: string, opts: ApiOptions = {}): Promise<Loaded<Seller>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  if (isDemo(opts)) {
    const s = fixtureSellers().find((x) => x.slug === slug);
    if (!s) return Promise.resolve({ kind: 'notFound' });
    const products = fixtureProducts(opts.now ?? Date.now())
      .filter((p) => p.seller.slug === slug)
      .filter(visibleTo(opts.audience))
      .sort((a, b) => b.sold - a.sold)
      .map(toSummary);
    return Promise.resolve({ kind: 'ok', data: { ...s, products } });
  }
  return read<Seller>(`/v1/market/sellers/${encodeURIComponent(slug)}`, opts);
}

const COLLECTIONS: { slug: Collection['slug']; title: string; blurb: string; image: string; picks: string[] }[] = [
  {
    slug: 'science-lab',
    title: 'Set up a new science lab',
    blurb: 'Optics, glass and safety kit to the CBSE practical list, from two Ambala and Pune workshops.',
    image: 'col-lab',
    picks: ['microscope', 'beakers', 'test-tubes', 'safety-goggles', 'anatomy-model', 'petri-dishes'],
  },
  {
    slug: 'sports-day',
    title: 'Sports day',
    blurb: 'Willow, leather and court games at team prices, hand-made in Jalandhar and Meerut.',
    image: 'col-sports',
    picks: ['cricket-bat', 'cricket-balls', 'football', 'training-cones', 'badminton', 'yoga-mats'],
  },
  {
    slug: 'new-academic-year',
    title: 'New academic year',
    blurb: 'Uniforms, textbooks and a full pencil case, ready for the first morning of term.',
    image: 'col-new-year',
    picks: ['blazer', 'textbook-set', 'notebooks', 'backpack', 'geometry-set', 'school-shoes'],
  },
];

export function getHome(opts: ApiOptions = {}): Promise<Loaded<HomeFeed>> {
  if (!isDemo(opts)) {
    const audience = opts.audience ? `?audience=${opts.audience}` : '';
    return read<HomeFeed>(`/v1/market/home${audience}`, opts);
  }
  return Promise.resolve().then(() => {
    const now = opts.now ?? Date.now();
    const all = fixtureProducts(now).filter(visibleTo(opts.audience));
    const bySlug = new Map(all.map((p) => [p.slug, p]));
    const collections = COLLECTIONS.map((c) => ({
      slug: c.slug,
      title: c.title,
      blurb: c.blurb,
      image: { src: EDITORIAL[c.image]!.src, alt: EDITORIAL[c.image]!.alt },
      products: c.picks.map((s) => bySlug.get(s)).filter((p): p is Product => Boolean(p)).map(toSummary),
    })).filter((c) => c.products.length >= 3);
    const counts = Object.fromEntries(CATEGORIES.map((c) => [c, all.filter((p) => p.category === c).length])) as Record<Category, number>;
    const sellers = fixtureSellers();
    return {
      kind: 'ok' as const,
      data: {
        collections,
        bestSellers: [...all].sort((a, b) => b.sold - a.sold).slice(0, 8).map(toSummary),
        newArrivals: [...all].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 8).map(toSummary),
        topSellers: [...sellers]
          .filter((s) => all.some((p) => p.seller.slug === s.slug))
          .sort((a, b) => b.rating * Math.log(b.reviews) - a.rating * Math.log(a.reviews))
          .slice(0, 6)
          .map((s) => ({
            slug: s.slug,
            name: s.name,
            city: s.city,
            state: s.state,
            rating: s.rating,
            verified: s.verified,
            initials: s.initials,
            palette: s.palette,
            tagline: s.tagline,
            ordersServed: s.ordersServed,
            banner: s.banner,
          })),
        categoryCounts: counts,
        stats: { sellers: sellers.length, products: all.length, schools: 412 },
      },
    };
  });
}

// ---------------------------------------------------------- the buyer's own

/** The signed-in buyer: a school purchase officer or a parent. Bearer reads: never cached. */
export function getBuyer(token: string, opts: ApiOptions & { demoKind?: Buyer['kind'] } = {}): Promise<Loaded<Buyer>> {
  if (isDemo(opts)) return Promise.resolve(opts.demoKind ? { kind: 'ok', data: fixtureBuyer(opts.demoKind) } : { kind: 'noPermission' });
  return read<Buyer>('/v1/market/me', opts, token);
}

export function listOrders(token: string, opts: ApiOptions & { demoKind?: Buyer['kind']; demoExtra?: Order[] } = {}): Promise<Loaded<{ items: Order[] }>> {
  if (isDemo(opts)) {
    if (!opts.demoKind) return Promise.resolve({ kind: 'noPermission' });
    const items = [...(opts.demoExtra ?? []), ...fixtureOrders(opts.demoKind, opts.now ?? Date.now())];
    return Promise.resolve({ kind: 'ok', data: { items } });
  }
  return read<{ items: Order[] }>('/v1/market/me/orders', opts, token);
}

/** The paths the writes go to, so the BFF and its tests agree on them. */
export const WRITE_PATHS = {
  orders: '/v1/market/orders',
  quotes: '/v1/market/quotes',
} as const;
