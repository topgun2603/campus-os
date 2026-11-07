import type { ApiClient, components } from '@campus-os/api-client';
import type { NetworkPreview } from './preview.source.js';

/**
 * The platform's course review queue (S3-WEB-14), from ADR-0014's API.
 *
 * The queue, approve and reject are the review flow's own
 * (`GET /v1/platform/network/reviews`, `POST .../{id}/approve|reject`). The
 * fourth, `preview`, is the reviewer's preview (S3-API-53): that course's
 * lessons and media only, read-only and time-boxed, written into the school's
 * own audit trail with the reason the school reads. It used to open the whole
 * school as a support session, which was far more than a reviewer needs.
 */
export type NetworkReview = components['schemas']['NetworkReview'];
export type ReviewDecision = NetworkReview['decision'];
/** Who is selling (S4-API-14): a school, or an independent creator (ADR-0020). */
export type SellerKind = NetworkReview['sellerKind'];

/** The minutes a preview lasts: well inside the API's sixty. */
export const PREVIEW_MINUTES = 30;

/** The shortest note the API accepts, for a rejection. */
export const NOTE_MIN = 3;

export interface ReviewSource {
  /** One decision's rows; sellerKind narrows to schools or creators, absent is both. */
  queue(decision: ReviewDecision, sellerKind?: SellerKind): Promise<NetworkReview[]>;
  approve(reviewId: string, note?: string): Promise<NetworkReview>;
  /** The note is required; the screen refuses before asking, and the API refuses after. */
  reject(reviewId: string, note: string): Promise<NetworkReview>;
  /** A time-boxed, read-only preview of the course under review, with the reason the school will read. */
  preview(reviewId: string, reason: string, minutes?: number): Promise<NetworkPreview>;
}

/**
 * 0 is "never reached the server". 403 is a caller who may not do this. 409 is
 * a stale review: decided, withdrawn or changed. 410 is a preview that ran out.
 */
export class ReviewError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The review API returned ${status}`);
    this.name = 'ReviewError';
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
    throw new ReviewError(0);
  }
}

export function apiReviewSource(client: ApiClient): ReviewSource {
  return {
    async queue(decision, sellerKind) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/reviews', {
          params: { query: sellerKind ? { decision, sellerKind } : { decision } },
        }),
      );
      if (!response.ok || !data) throw new ReviewError(response.status);
      return data;
    },

    async approve(reviewId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/reviews/{id}/approve', {
          params: { path: { id: reviewId } },
          body: note ? { note } : {},
        }),
      );
      if (!response.ok || !data) throw new ReviewError(response.status, said(error));
      return data;
    },

    async reject(reviewId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/reviews/{id}/reject', {
          params: { path: { id: reviewId } },
          body: { note },
        }),
      );
      if (!response.ok || !data) throw new ReviewError(response.status, said(error));
      return data;
    },

    async preview(reviewId, reason, minutes = PREVIEW_MINUTES) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/reviews/{id}/preview', {
          params: { path: { id: reviewId } },
          body: { reason, minutes },
        }),
      );
      if (!response.ok || !data) throw new ReviewError(response.status, said(error));
      return data;
    },
  };
}
