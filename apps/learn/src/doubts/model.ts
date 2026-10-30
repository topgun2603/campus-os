/**
 * Course doubts as the website holds them (S4-PUB-21, from S4-API-35): read
 * field by field, so only what a page draws reaches the browser.
 */

export interface DoubtSummary {
  id: string;
  title: string;
  body: string;
  authorName: string;
  mine: boolean;
  lessonId: string | null;
  lessonTitle: string | null;
  commentCount: number;
  answered: boolean;
  status: 'visible' | 'hidden';
  createdAt: string;
  lastActivityAt: string;
}

export interface DoubtComment {
  id: string;
  authorKind: 'buyer' | 'creator';
  authorName: string;
  mine: boolean;
  body: string;
  isAnswer: boolean;
  createdAt: string;
}

export interface DoubtThread extends DoubtSummary {
  comments: DoubtComment[];
  answeredCommentId: string | null;
  mayMarkAnswer: boolean;
  /** The creator's view only. */
  courseTitle?: string;
}

export interface CreatorDoubt extends DoubtSummary {
  entryId: string;
  courseTitle: string;
}

export interface DoubtPage<T = DoubtSummary> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  facets: { answered: number; unanswered: number };
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

export function readSummary(v: unknown): DoubtSummary {
  const r = obj(v);
  return {
    id: str(r['id']),
    title: str(r['title']),
    body: str(r['body']),
    authorName: str(r['authorName']) || 'A learner',
    mine: r['mine'] === true,
    lessonId: strOrNull(r['lessonId']),
    lessonTitle: strOrNull(r['lessonTitle']),
    commentCount: int(r['commentCount']),
    answered: r['answered'] === true,
    status: r['status'] === 'hidden' ? 'hidden' : 'visible',
    createdAt: str(r['createdAt']),
    lastActivityAt: str(r['lastActivityAt']),
  };
}

export const readCreatorDoubt = (v: unknown): CreatorDoubt => ({
  ...readSummary(v),
  entryId: str(obj(v)['entryId']),
  courseTitle: str(obj(v)['courseTitle']),
});

export function readThread(v: unknown): DoubtThread {
  const r = obj(v);
  const course = strOrNull(r['courseTitle']);
  return {
    ...readSummary(v),
    comments: (Array.isArray(r['comments']) ? r['comments'] : []).map((c): DoubtComment => {
      const x = obj(c);
      return {
        id: str(x['id']),
        authorKind: x['authorKind'] === 'creator' ? 'creator' : 'buyer',
        authorName: str(x['authorName']) || 'A learner',
        mine: x['mine'] === true,
        body: str(x['body']),
        isAnswer: x['isAnswer'] === true,
        createdAt: str(x['createdAt']),
      };
    }),
    answeredCommentId: strOrNull(r['answeredCommentId']),
    mayMarkAnswer: r['mayMarkAnswer'] === true,
    ...(course ? { courseTitle: course } : {}),
  };
}

export function readPage<T>(v: unknown, read: (x: unknown) => T): DoubtPage<T> {
  const r = obj(v);
  const f = obj(r['facets']);
  return {
    items: (Array.isArray(r['items']) ? r['items'] : []).map(read),
    total: int(r['total']),
    page: int(r['page']) || 1,
    pageSize: int(r['pageSize']) || 20,
    facets: { answered: int(f['answered']), unanswered: int(f['unanswered']) },
  };
}

export const MAX_DOUBT_TITLE = 200;
export const MAX_DOUBT_BODY = 5000;
export const REPORT_REASONS = ['inappropriate', 'spam', 'unsafe_for_children', 'off_topic', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
