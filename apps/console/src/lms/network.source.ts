import type { ApiClient, components } from '@campus-os/api-client';
import { LmsError, LmsWriteError, reach, said } from './lms.source.js';

/**
 * A course's place on the network catalogue (S3-WEB-14), the school's side of
 * ADR-0014: where the review has got to, what our reviewer said, and the
 * offer, which is also the resubmit, and the withdrawal.
 *
 * Resubmitting is the same call as offering: each offer is a new revision that
 * supersedes the open review, so there is no separate endpoint to call.
 */
export type NetworkStatus = components['schemas']['NetworkListingStatus'];
export type ReviewState = NetworkStatus['reviewState'];

export interface NetworkSource {
  /** `null` when the course has no listing yet: it cannot be offered until it has a price. */
  status(courseId: string): Promise<NetworkStatus | null>;
  offer(courseId: string): Promise<NetworkStatus>;
  withdraw(courseId: string): Promise<NetworkStatus>;
}

export function apiNetworkSource(client: ApiClient): NetworkSource {
  return {
    async status(courseId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/courses/{id}/listing/network', { params: { path: { id: courseId } } }),
      );
      if (response.status === 404) return null;
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async offer(courseId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/learning/courses/{id}/listing/network', { params: { path: { id: courseId } } }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async withdraw(courseId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/learning/courses/{id}/listing/network/withdraw', {
          params: { path: { id: courseId } },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },
  };
}
