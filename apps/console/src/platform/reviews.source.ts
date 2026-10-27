import type { ApiClient, components } from '@ai-school/api-client';
import type { SupportSession } from './platform.source.js';

/**
 * The platform's course review queue (S3-WEB-14), from ADR-0014's API.
 *
 * The queue, approve and reject are the review flow's own
 * (`GET /v1/platform/network/reviews`, `POST .../{id}/approve|reject`). The
 * fourth, `preview`, is not new API: it opens the seller's school as a support
 * session, which is the one door a platform operator has into a school's
 * lessons and the one that writes to the school's own audit trail with a
 * reason the school reads. A narrower, read-only reviewer preview is S3-API-53.
 */
export type NetworkReview = components['schemas']['NetworkReview'];
export type ReviewDecision = NetworkReview['decision'];

/** The minutes a preview session lasts: well inside the API's ninety. */
export const PREVIEW_MINUTES = 30;

/** The shortest note the API accepts, for a rejection. */
export const NOTE_MIN = 3;

export interface ReviewSource {
  queue(decision: ReviewDecision): Promise<NetworkReview[]>;
  approve(reviewId: string, note?: string): Promise<NetworkReview>;
  /** The note is required; the screen refuses before asking, and the API refuses after. */
  reject(reviewId: string, note: string): Promise<NetworkReview>;
  /** A time-boxed support session in the seller's school, with the reason the school will read. */
  preview(sellerTenantId: string, reason: string, minutes?: number): Promise<SupportSession>;
}

/** 0 is "never reached the server". 403 is a caller who is not a platform operator. 409 is a stale review. */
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
    async queue(decision) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/reviews', { params: { query: { decision } } }),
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

    async preview(sellerTenantId, reason, minutes = PREVIEW_MINUTES) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/schools/{id}/open', {
          params: { path: { id: sellerTenantId } },
          body: { reason, minutes },
        }),
      );
      if (!response.ok || !data) throw new ReviewError(response.status, said(error));
      return data;
    },
  };
}
