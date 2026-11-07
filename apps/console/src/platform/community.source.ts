import type { ApiClient, components } from '@campus-os/api-client';

/**
 * What learners write on a course, moderated by the platform (S4-WEB-23), from
 * S4-API-34's reviews and S4-API-35's doubts on the market_moderation cell:
 * the reviews, paged and filtered by the server, hidden with a reason and shown
 * again; and the reports learners raise on a doubt or a reply, dismissed or
 * acted on by hiding what was reported.
 */
export type PlatformReview = components['schemas']['PlatformReview'];
export type ReviewPage = components['schemas']['PlatformReviewPage'];
export type DoubtReport = components['schemas']['DoubtReport'];
export type DoubtReportPage = components['schemas']['DoubtReportPage'];

export type ReviewStatus = 'visible' | 'hidden' | 'all';
export type ReviewSort = 'newest' | 'oldest' | 'highest' | 'lowest';
export type ReportStatus = 'open' | 'dismissed' | 'actioned' | 'all';

export interface ReviewQuery {
  page: number;
  pageSize: number;
  q?: string;
  status: ReviewStatus;
  /** Only these stars; empty is every star. */
  stars: readonly number[];
  /** true: replied to; false: waiting; undefined: either. */
  replied?: boolean;
  sort: ReviewSort;
}

export interface ReportQuery {
  page: number;
  pageSize: number;
  q?: string;
  status: ReportStatus;
}

/** The shortest reason the API accepts for hiding or dismissing. */
export const REASON_MIN = 3;

export interface CommunitySource {
  reviews(query: ReviewQuery): Promise<ReviewPage>;
  hideReview(id: string, reason: string): Promise<PlatformReview>;
  showReview(id: string): Promise<PlatformReview>;
  reports(query: ReportQuery): Promise<DoubtReportPage>;
  dismissReport(id: string, reason: string): Promise<void>;
  /** Hide what a report is about - the doubt, or the one reply - which actions its open reports. */
  hideReported(report: DoubtReport, reason: string): Promise<void>;
}

/** 0 is "never reached the server"; 403 a caller who may not; 404 or 409 a row that moved. */
export class CommunityError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The moderation API returned ${status}`);
    this.name = 'CommunityError';
  }
}

const said = (error: unknown): string => {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new CommunityError(0);
  }
}

/** Only the parameters that say something: an absent one is the server's default. */
const present = <T extends object>(query: T): T =>
  Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== '')) as T;

export function apiCommunitySource(client: ApiClient): CommunitySource {
  const decided = async <T>(call: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T | undefined> => {
    const { data, error, response } = await reach(call);
    if (!response.ok) throw new CommunityError(response.status, said(error));
    return data;
  };
  const review = async (call: () => Promise<{ data?: PlatformReview; error?: unknown; response: Response }>) => {
    const data = await decided(call);
    if (!data) throw new CommunityError(500);
    return data;
  };
  return {
    async reviews(query) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/market/reviews', {
          params: {
            query: present({
              page: query.page,
              pageSize: query.pageSize,
              q: query.q?.trim() ?? '',
              status: query.status,
              stars: query.stars.join(','),
              ...(query.replied === undefined ? {} : { replied: query.replied }),
              sort: query.sort,
            }),
          },
        }),
      );
      if (!response.ok || !data) throw new CommunityError(response.status);
      return data;
    },
    hideReview: (id, reason) =>
      review(() => client.POST('/v1/platform/market/reviews/{id}/hide', { params: { path: { id } }, body: { reason } })),
    showReview: (id) => review(() => client.POST('/v1/platform/market/reviews/{id}/show', { params: { path: { id } } })),
    async reports(query) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/market/doubt-reports', {
          params: { query: present({ page: query.page, pageSize: query.pageSize, q: query.q?.trim() ?? '', status: query.status }) },
        }),
      );
      if (!response.ok || !data) throw new CommunityError(response.status);
      return data;
    },
    async dismissReport(id, reason) {
      await decided(() => client.POST('/v1/platform/market/doubt-reports/{id}/dismiss', { params: { path: { id } }, body: { reason } }));
    },
    async hideReported(report, reason) {
      await decided(() =>
        report.commentId
          ? client.POST('/v1/platform/market/doubts/{id}/comments/{commentId}/hide', {
              params: { path: { id: report.doubtId, commentId: report.commentId } },
              body: { reason },
            })
          : client.POST('/v1/platform/market/doubts/{id}/hide', { params: { path: { id: report.doubtId } }, body: { reason } }),
      );
    },
  };
}
