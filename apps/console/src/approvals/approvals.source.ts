import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where the approval queue comes from.
 *
 * The same two-implementations-one-type shape as the roster: the screen
 * cannot tell the real client from a fixture, which is what makes the
 * fixture worth having - a queue with a request somebody else has already
 * decided is a state the real API produces and a tidy fixture never would.
 */
export type ApprovalRequest = components['schemas']['ApprovalRequest'];

export type Verdict = 'approved' | 'rejected';

export interface ApprovalSource {
  /** Pending, in the modules this person holds approve on. */
  waiting(): Promise<ApprovalRequest[]>;
  decide(id: string, verdict: Verdict, reason: string): Promise<ApprovalRequest>;
}

export function apiApprovalSource(client: ApiClient): ApprovalSource {
  return {
    async waiting() {
      const { data, response } = await client.GET('/v1/approvals', {
        // The server's own question. Filtering a full queue here would mean
        // the console deciding what "waiting on me" means, and it would
        // decide it differently from the endpoint the button then calls.
        params: { query: { waitingOnMe: true } },
      });
      // `response.ok` rather than the client's `error`, which these two
      // operations type as `never` - they declare no error schema, so
      // narrowing on it collapses the branch and the status is unreachable.
      // The status is the whole point here: 403, 409 and 500 are three
      // different things on screen.
      if (!response.ok || !data) throw new ApprovalsError(response.status);
      return data;
    },

    async decide(id, verdict, reason) {
      const { data, response } = await client.POST('/v1/approvals/{id}/decide', {
        params: { path: { id } },
        body: { status: verdict, reason },
      });
      if (!response.ok || !data) throw new ApprovalsError(response.status);
      return data;
    },
  };
}

/**
 * The status, carried through.
 *
 * 403 is a refusal, 409 is somebody else having got there first, and 500 is
 * a failure. The queue shows three different things for those three, and it
 * cannot if all it has is "it did not work".
 */
export class ApprovalsError extends Error {
  constructor(readonly status: number) {
    super(`The approvals API returned ${status}`);
    this.name = 'ApprovalsError';
  }
}
