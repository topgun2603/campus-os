import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where the dashboard's recent activity comes from: the audit trail.
 *
 * The same shape as the approval queue's source, for the same reason. The
 * panel cannot tell the real client from a fixture, so the tests can hand it
 * a trail that refuses, fails or is empty - states the real API produces and
 * a screen rendered against it on a good day never shows.
 *
 * `GET /v1/audit` (S1-API-07) is the list, not the detail: it carries who,
 * what and when, and never the before-and-after values. Those are masked per
 * field behind `GET /v1/audit/{id}` (S1-API-10), so this panel shows exactly
 * what the audit screen's list shows and nothing a role is masked from.
 */
export type ActivityEntry = components['schemas']['AuditEntry'];

export interface ActivitySource {
  /** The latest events this person may see, newest first. */
  recent(limit: number): Promise<ActivityEntry[]>;
}

export function apiActivitySource(client: ApiClient): ActivitySource {
  return {
    async recent(limit) {
      const { data, response } = await client.GET('/v1/audit', {
        params: { query: { limit } },
      });
      // The status is what the panel needs: 403 is "not part of your role",
      // anything else is a failure to retry. `response.ok` rather than the
      // client's `error`, so a non-JSON failure still carries its status.
      if (!response.ok || !data) throw new ActivityError(response.status);
      return data.items;
    },
  };
}

export class ActivityError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/audit returned ${status}`);
    this.name = 'ActivityError';
  }
}
