import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The platform's refund dispute queue (S3-WEB-16), from S3-API-51.
 *
 * A dispute is a learner's refund request that fell outside the network refund
 * policy, so AI School decides it. Any operator holding the `network_disputes`
 * cell decides (S3-API-57). The row carries only what the API exposes about the
 * purchase and the request; the learner is never named here.
 */
export type RefundDispute = components['schemas']['NetworkRefundDispute'];

/** The shortest note the API accepts, for a refusal. */
export const NOTE_MIN = 3;

export interface DisputeSource {
  queue(): Promise<RefundDispute[]>;
  approve(id: string, note?: string): Promise<RefundDispute>;
  /** The note is required and is shown to the learner; the screen refuses before asking. */
  decline(id: string, note: string): Promise<RefundDispute>;
}

/**
 * 0 is "never reached the server". 403 may not. 409 is a dispute decided
 * already. 502/503 are the aggregator refusing or not answering.
 */
export class DisputeError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The dispute API returned ${status}`);
    this.name = 'DisputeError';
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
    throw new DisputeError(0);
  }
}

export function apiDisputeSource(client: ApiClient): DisputeSource {
  return {
    async queue() {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/refunds', { params: { query: { status: 'open' } } }),
      );
      if (!response.ok || !data) throw new DisputeError(response.status);
      return data;
    },

    async approve(id, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/refunds/{id}/approve', {
          params: { path: { id } },
          body: note ? { note } : {},
        }),
      );
      if (!response.ok || !data) throw new DisputeError(response.status, said(error));
      return data;
    },

    async decline(id, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/refunds/{id}/decline', {
          params: { path: { id } },
          body: { note },
        }),
      );
      if (!response.ok || !data) throw new DisputeError(response.status, said(error));
      return data;
    },
  };
}
