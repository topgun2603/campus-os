/**
 * The marketplace catalogue, as the site reads it.
 *
 * Every read goes from this site's own server to the API (ADR-0020 section 1:
 * the API has no CORS, and the browser never holds a token). The catalogue
 * endpoints are signed out (`S4-API-17`), so nothing here carries a
 * credential.
 *
 * A read never throws. It returns one of the states a screen draws, so a page
 * cannot forget the API being down: the type makes it handle `error` the same
 * way it handles `ok`.
 */

export interface MarketSeller {
  name: string;
  slug: string;
}

export interface MarketCourse {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  classLabel: string | null;
  subjectLabel: string | null;
  categorySlug: string | null;
  language: string;
  lessonCount: number;
  pricePaise: number;
  gstRateBp: number;
  taxPaise: number;
  totalPaise: number;
  seller: MarketSeller;
  listedAt: string;
  /** Average stars to one decimal, and how many rated it (S4-API-34). Absent from an older API. */
  ratingAverage?: number | null;
  ratingCount?: number;
}

export interface MarketCoursePage {
  items: MarketCourse[];
  nextCursor: string | null;
}

export interface MarketCategory {
  slug: string;
  name: string;
  courseCount: number;
}

export interface MarketCategoryList {
  items: MarketCategory[];
}

export interface MarketCreator {
  name: string;
  slug: string;
  courseCount: number;
  courses: MarketCourse[];
  /** S4-API-25: what the teacher chose to show. Absent from an older API, so optional. */
  bio?: string | null;
  subjects?: string[];
  /** Null: no photograph. Otherwise the version for /creators/{slug}/photo. */
  photoVersion?: string | null;
}

/**
 * What a read came back as. `noPermission` is a 401 or 403: the catalogue is
 * open today, but a region block or a suspended listing would arrive as one,
 * and the screen has a state for it rather than calling it a crash.
 */
export type Loaded<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'notFound' }
  | { kind: 'noPermission' }
  | { kind: 'error'; reason: 'unreachable' | 'busy' | 'server' | 'invalid' };

export type FetchLike = (input: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>;

export interface ApiOptions {
  /** The API base, e.g. http://127.0.0.1:3000. From API_URL, never a literal in a page. */
  baseUrl?: string;
  /** Injected in tests; the global fetch otherwise. */
  fetch?: FetchLike;
  /** Seconds the server may reuse a catalogue read. */
  revalidate?: number;
  timeoutMs?: number;
  /**
   * The host of a white-label brand (S4-PUB-24, src/brand.ts). Sent with the
   * read as `brand`, so the API lists only the brand's own courses.
   */
  brand?: string;
}

export const apiBase = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

async function read<T>(path: string, opts: ApiOptions = {}): Promise<Loaded<T>> {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    const branded = opts.brand ? `${path}${path.includes('?') ? '&' : '?'}brand=${encodeURIComponent(opts.brand)}` : path;
    response = await doFetch(`${opts.baseUrl ?? apiBase()}${branded}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 6000),
      next: { revalidate: opts.revalidate ?? 60 },
    });
  } catch {
    return { kind: 'error', reason: 'unreachable' };
  }
  if (response.status === 404) return { kind: 'notFound' };
  if (response.status === 401 || response.status === 403) return { kind: 'noPermission' };
  if (response.status === 429) return { kind: 'error', reason: 'busy' };
  if (response.status === 400) return { kind: 'error', reason: 'invalid' };
  if (!response.ok) return { kind: 'error', reason: 'server' };
  try {
    return { kind: 'ok', data: (await response.json()) as T };
  } catch {
    return { kind: 'error', reason: 'server' };
  }
}

// ------------------------------------------------------------- the search

export const SORTS = ['relevance', 'newest', 'price_asc', 'price_desc'] as const;
export type Sort = (typeof SORTS)[number];

/** Price bands the facet offers, in rupees. Free is its own band. */
export const PRICE_BANDS = {
  free: { max: 0 },
  under500: { min: 1, max: 49_999 },
  '500to2000': { min: 50_000, max: 200_000 },
  over2000: { min: 200_001 },
} as const satisfies Record<string, { min?: number; max?: number }>;
export type PriceBand = keyof typeof PRICE_BANDS;

export const LANGUAGES = ['en', 'ta', 'hi'] as const;
export type CourseLanguage = (typeof LANGUAGES)[number];

export interface SearchQuery {
  q: string;
  category: string | null;
  language: CourseLanguage | null;
  price: PriceBand | null;
  sort: Sort | null;
  cursor: string | null;
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? '')).trim();

/**
 * The URL's search parameters, made safe. Anything the API would refuse is
 * dropped here rather than sent, so a hand-edited link shows results instead
 * of an error page.
 */
export function parseSearch(params: Record<string, string | string[] | undefined>): SearchQuery {
  const q = one(params['q']).replace(/\s+/g, ' ').slice(0, 100);
  const category = one(params['category']);
  const language = one(params['language']);
  const price = one(params['price']);
  const sort = one(params['sort']);
  const cursor = one(params['cursor']);
  return {
    q,
    category: SLUG_RE.test(category) && category.length <= 60 ? category : null,
    language: (LANGUAGES as readonly string[]).includes(language) ? (language as CourseLanguage) : null,
    price: Object.hasOwn(PRICE_BANDS, price) ? (price as PriceBand) : null,
    sort: (SORTS as readonly string[]).includes(sort) && (sort !== 'relevance' || q) ? (sort as Sort) : null,
    cursor: /^[A-Za-z0-9_-]{1,100}$/.test(cursor) ? cursor : null,
  };
}

/** The query string the API takes for a search. */
export function apiSearchParams(query: SearchQuery, limit = 24): URLSearchParams {
  const out = new URLSearchParams();
  if (query.q) out.set('q', query.q);
  if (query.category) out.set('category', query.category);
  if (query.language) out.set('language', query.language);
  if (query.price) {
    const band: { min?: number; max?: number } = PRICE_BANDS[query.price];
    if (band.min !== undefined) out.set('minPricePaise', String(band.min));
    if (band.max !== undefined) out.set('maxPricePaise', String(band.max));
  }
  if (query.sort) out.set('sort', query.sort);
  if (query.cursor) out.set('cursor', query.cursor);
  out.set('limit', String(limit));
  return out;
}

/** The site's own link for a search, with one facet changed. `null` removes it. */
export function searchHref(query: SearchQuery, change: Partial<SearchQuery> = {}): string {
  const next = { ...query, cursor: null, ...change };
  const out = new URLSearchParams();
  if (next.q) out.set('q', next.q);
  if (next.category) out.set('category', next.category);
  if (next.language) out.set('language', next.language);
  if (next.price) out.set('price', next.price);
  if (next.sort) out.set('sort', next.sort);
  if (next.cursor) out.set('cursor', next.cursor);
  const s = out.toString();
  return s ? `/search?${s}` : '/search';
}

export const isFiltered = (q: SearchQuery): boolean =>
  Boolean(q.q || q.category || q.language || q.price || q.sort);

// ------------------------------------------------------------------ reads

export const listCourses = (query: SearchQuery, opts?: ApiOptions, limit?: number) =>
  read<MarketCoursePage>(`/v1/market/courses?${apiSearchParams(query, limit).toString()}`, opts);

export const getCourse = (slug: string, opts?: ApiOptions) =>
  SLUG_RE.test(slug)
    ? read<MarketCourse>(`/v1/market/courses/${encodeURIComponent(slug)}`, opts)
    : Promise.resolve<Loaded<MarketCourse>>({ kind: 'notFound' });

export const listCategories = (opts?: ApiOptions) => read<MarketCategoryList>('/v1/market/categories', opts);

export const getCreator = (slug: string, opts?: ApiOptions) =>
  SLUG_RE.test(slug)
    ? read<MarketCreator>(`/v1/market/creators/${encodeURIComponent(slug)}`, opts)
    : Promise.resolve<Loaded<MarketCreator>>({ kind: 'notFound' });

export const EMPTY_QUERY: SearchQuery = {
  q: '',
  category: null,
  language: null,
  price: null,
  sort: null,
  cursor: null,
};

// ------------------------------------------------------------- formatting

/** "₹1,180" or "₹1,180.50". Paise in, Indian grouping out. */
export function rupees(paise: number): string {
  const whole = paise % 100 === 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(paise / 100);
}

/**
 * Which of the six cover palettes a course wears. From the slug, so a course
 * keeps its face across pages and deploys, and neighbours rarely match.
 */
export function coverIndex(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h % 6;
}

/** Two letters for a cover or an avatar: "Physics for Class 9" -> "PC". */
export function monogram(text: string): string {
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w.length > 0 && !/^(for|the|and|of|a|an|in|to|with)$/i.test(w));
  const first = words[0] ?? text;
  const second = words[1];
  return (Array.from(first)[0] ?? '').toUpperCase() + (second ? (Array.from(second)[0] ?? '').toUpperCase() : '');
}

// ------------------------------------------------------------- shorts (S4-PUB-11)

export interface FeedShort {
  id: string;
  caption: string;
  durationSeconds: number;
  width: number;
  height: number;
  seller: { name: string; slug: string | null; photoVersion: string | null };
  course: { slug: string; title: string; totalPaise: number } | null;
  listedAt: string;
  thumbnailVersion: string;
}

export interface FeedPage {
  items: FeedShort[];
  nextCursor: string | null;
}

const CURSOR_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Approved shorts, newest first (ADR-0024). Fresh within half a minute. */
export const listShorts = (cursor?: string | null, opts?: ApiOptions) =>
  read<FeedPage>(`/v1/market/shorts${cursor && CURSOR_RE.test(cursor) ? `?cursor=${cursor}` : ''}`, { revalidate: 30, ...opts });
