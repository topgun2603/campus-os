import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The dashboard's panels beyond the summary: each one its own read.
 *
 * Separate calls because they fail separately and are permitted separately. A
 * teacher is refused the fee collection and an accounts clerk the events; that
 * refusal is a 403 on one card, never a failure of the page, and it is the
 * server (not this file) that says who may see what.
 *
 * The endpoints already exist and are read elsewhere (finance, events,
 * admissions, staff); this file asks the same questions in the dashboard's own
 * shape so the cards can be handed fixtures in tests.
 */
export type CollectionSummary = components['schemas']['CollectionSummary'];
export type Pipeline = components['schemas']['Pipeline'];
export type SchoolEvent = components['schemas']['SchoolEvent'];
export type MyNotice = components['schemas']['MyNotice'];
export type LeaveRequest = components['schemas']['LeaveRequest'];
export type PayrollRun = components['schemas']['PayrollRun'];

export class PanelError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`GET ${path} returned ${status}`);
    this.name = 'PanelError';
  }
}

export interface PanelSource {
  collection(): Promise<CollectionSummary>;
  pipeline(): Promise<Pipeline>;
  /** Published events from `from` to `to`, both ISO dates. */
  events(from: string, to: string): Promise<SchoolEvent[]>;
  notices(): Promise<MyNotice[]>;
  /** Leave waiting for a decision. */
  pendingLeave(): Promise<LeaveRequest[]>;
  /** Payroll runs still in draft: waiting for somebody to approve them. */
  draftPayroll(): Promise<PayrollRun[]>;
}

export function apiPanelSource(client: ApiClient): PanelSource {
  return {
    async collection() {
      const { data, response } = await client.GET('/v1/finance/collection', { params: { query: {} } });
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/finance/collection');
      return data;
    },
    async pipeline() {
      const { data, response } = await client.GET('/v1/admissions/pipeline', { params: { query: {} } });
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/admissions/pipeline');
      return data;
    },
    async events(from, to) {
      const { data, response } = await client.GET('/v1/events', { params: { query: { from, to } } });
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/events');
      return data.events;
    },
    async notices() {
      const { data, response } = await client.GET('/v1/me/notices', {});
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/me/notices');
      return data;
    },
    async pendingLeave() {
      // The first page is what the panel has room for; the HR tab has the rest.
      const { data, response } = await client.GET('/v1/staff/leave', { params: { query: { status: 'pending' } } });
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/staff/leave');
      return data.items;
    },
    async draftPayroll() {
      const { data, response } = await client.GET('/v1/staff/payroll', { params: { query: {} } });
      if (!response.ok || !data) throw new PanelError(response.status, '/v1/staff/payroll');
      // The status filter on this endpoint is the staff register's; a run's own
      // status is read here.
      return data.filter((run) => run.status === 'draft');
    },
  };
}
