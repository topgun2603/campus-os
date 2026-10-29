/**
 * Course reviews as the website holds them (S4-PUB-20, from S4-API-34): read
 * field by field from the API, so only what a page draws reaches the browser.
 */

export interface ReviewReply {
  body: string;
  sellerName: string;
  repliedAt: string;
}

export interface PublicReview {
  id: string;
  stars: number;
  body: string | null;
  reviewerName: string;
  createdAt: string;
  editedAt: string | null;
  reply: ReviewReply | null;
}

export interface RatingSummary {
  average: number | null;
  count: number;
  /** 1 to 5 stars, in that order. */
  byStars: number[];
}

export interface PublicReviewPage {
  items: PublicReview[];
  total: number;
  page: number;
  pageSize: number;
  summary: RatingSummary;
}

export interface OwnReview extends PublicReview {
  status: 'visible' | 'hidden';
}

export interface MyReview {
  courseTitle: string;
  mayReview: boolean;
  review: OwnReview | null;
}

export interface CreatorReview extends OwnReview {
  entryId: string;
  courseTitle: string;
}

export interface ReviewFacets {
  stars: number[];
  replied: number;
  unreplied: number;
}

export interface CreatorReviewPage {
  items: CreatorReview[];
  total: number;
  page: number;
  pageSize: number;
  facets: ReviewFacets;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const int = (v: unknown, min = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.round(v)) : min);
const fiveCounts = (v: unknown): number[] => {
  const a = Array.isArray(v) ? v : [];
  return [0, 1, 2, 3, 4].map((i) => int(a[i]));
};

function readReply(v: unknown): ReviewReply | null {
  const r = obj(v);
  return typeof r['body'] === 'string' ? { body: r['body'], sellerName: str(r['sellerName']), repliedAt: str(r['repliedAt']) } : null;
}

export function readPublicReview(v: unknown): PublicReview {
  const r = obj(v);
  return {
    id: str(r['id']),
    stars: Math.min(5, int(r['stars'], 1)),
    body: strOrNull(r['body']),
    reviewerName: str(r['reviewerName']) || 'A learner',
    createdAt: str(r['createdAt']),
    editedAt: strOrNull(r['editedAt']),
    reply: readReply(r['reply']),
  };
}

export const readOwnReview = (v: unknown): OwnReview => ({
  ...readPublicReview(v),
  status: obj(v)['status'] === 'hidden' ? 'hidden' : 'visible',
});

export const readCreatorReview = (v: unknown): CreatorReview => ({
  ...readOwnReview(v),
  entryId: str(obj(v)['entryId']),
  courseTitle: str(obj(v)['courseTitle']),
});

export function readSummary(v: unknown): RatingSummary {
  const s = obj(v);
  return { average: typeof s['average'] === 'number' ? s['average'] : null, count: int(s['count']), byStars: fiveCounts(s['byStars']) };
}

const pageOf = (r: Raw) => ({ total: int(r['total']), page: int(r['page'], 1), pageSize: int(r['pageSize'], 1) });

export function readPublicPage(v: unknown): PublicReviewPage {
  const r = obj(v);
  return {
    items: (Array.isArray(r['items']) ? r['items'] : []).map(readPublicReview),
    ...pageOf(r),
    summary: readSummary(r['summary']),
  };
}

export function readCreatorPage(v: unknown): CreatorReviewPage {
  const r = obj(v);
  const f = obj(r['facets']);
  return {
    items: (Array.isArray(r['items']) ? r['items'] : []).map(readCreatorReview),
    ...pageOf(r),
    facets: { stars: fiveCounts(f['stars']), replied: int(f['replied']), unreplied: int(f['unreplied']) },
  };
}

export function readMyReview(v: unknown): MyReview {
  const r = obj(v);
  return { courseTitle: str(r['courseTitle']), mayReview: r['mayReview'] === true, review: r['review'] ? readOwnReview(r['review']) : null };
}

/** The average of a 1-5 count, to one decimal; null for none. */
export function averageOf(byStars: number[]): number | null {
  const n = byStars.reduce((a, b) => a + b, 0);
  return n ? Math.round((byStars.reduce((a, c, i) => a + c * (i + 1), 0) / n) * 10) / 10 : null;
}

export const MAX_REVIEW_CHARS = 2000;
