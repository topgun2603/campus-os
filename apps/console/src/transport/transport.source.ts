import type { ApiClient, components } from '@campus-os/api-client';
import { authedFetch } from '../auth/session.js';

/**
 * Transport, from `/v1/transport` (S4-TRA-01; the screen is S4-WEB-13).
 *
 * Where a pupil boards is child-safety data: the manifest and the pupil
 * picker are read only with the `transport` cell, and the API judges reach.
 * This file only says what to ask for.
 *
 * `said` is the API's own sentence on a 400, 403 or 409 - "the vehicle is
 * full" is the API's to say, and the contract does not enumerate it in full.
 */
export type RouteView = components['schemas']['RouteView'];
export type StopView = components['schemas']['StopView'];
export type VehicleView = components['schemas']['VehicleView'];
export type PaperCheck = components['schemas']['PaperCheck'];
export type CrewView = components['schemas']['CrewView'];
export type CrewMember = components['schemas']['CrewMember'];
export type RouteCrew = components['schemas']['RouteCrew'];
export type Manifest = components['schemas']['Manifest'];
export type ManifestStop = components['schemas']['ManifestStop'];
export type ManifestPupil = components['schemas']['ManifestPupil'];
export type AssignmentView = components['schemas']['AssignmentView'];
export type StudentSummary = components['schemas']['StudentSummary'];
export type StaffMember = components['schemas']['StaffMember'];

export type VehicleKind = 'bus' | 'van' | 'car';
export type CrewDuty = 'driver' | 'attendant';

export interface RouteDraft {
  branchId: string;
  code: string;
  name: string;
  vehicleId?: string;
  driverId?: string;
  attendantId?: string;
}

export interface RouteChange {
  vehicleId?: string | null;
  driverId?: string | null;
  attendantId?: string | null;
}

export interface StopDraft {
  seq: number;
  name: string;
  lat: number;
  lng: number;
  radiusM: number;
  pickupAt?: string;
  dropAt?: string;
}

export interface VehicleDraft {
  branchId: string;
  registrationNo: string;
  kind: VehicleKind;
  capacity: number;
  fitnessExpiresOn: string;
  permitExpiresOn: string;
  insuranceExpiresOn: string;
}

export interface CrewDraft {
  staffId: string;
  duty: CrewDuty;
  licenceNo?: string;
  licenceExpiresOn?: string;
}

/** What the screen shows at once: the routes (with their stops and crew) and the fleet. */
export interface TransportSnapshot {
  routes: RouteView[];
  vehicles: VehicleView[];
}

export type PreTripCheckView = components['schemas']['PreTripCheckView'];
export type PreTripList = components['schemas']['PreTripCheckList'];
export type PreTripItems = components['schemas']['PreTripItems'];
export type PaperRow = components['schemas']['RegisterRow'];
export type PaperList = components['schemas']['RegisterList'];
export type PaperKind = components['schemas']['TransportPaperKind'];
export type PaperState = components['schemas']['TransportPaperState'];
export type PaperSubject = components['schemas']['TransportPaperSubject'];
export type LogKind = components['schemas']['VehicleLogKind'];
export type VehicleLog = components['schemas']['VehicleLog'];
export type LogEntry = components['schemas']['LogEntry'];
export type LogEntryDraft = components['schemas']['AddLogEntry'];
export interface PaperFilter {
  readonly subject: PaperSubject | null;
  readonly state: PaperState | null;
  readonly q: string;
  readonly page: number;
  readonly pageSize: number;
}
export interface LogFilter {
  readonly from: string;
  readonly to: string;
  readonly page: number;
  readonly pageSize: number;
}
export type DeskStopChange = components['schemas']['DeskStopChangeView'];
export type StopChangeList = components['schemas']['StopChangeList'];
export type StopChangeStatus = components['schemas']['StopChangeStatus'];
export type NotRidingRow = components['schemas']['NotRidingView'];
export type NotRidingList = components['schemas']['NotRidingList'];
export interface StopChangeFilter {
  readonly status: StopChangeStatus | null;
  readonly from: string;
  readonly to: string;
  readonly page: number;
  readonly pageSize: number;
}
export interface NotRidingFilter {
  readonly from: string;
  readonly to: string;
  readonly page: number;
  readonly pageSize: number;
}
export interface PreTripQuery {
  from: string;
  to: string;
  failedOnly: boolean;
  page: number;
  pageSize: number;
}

export interface TransportSource {
  preTripChecks(query: PreTripQuery): Promise<PreTripList>;
  preTripItems(): Promise<PreTripItems>;
  setPreTripItems(items: { key: string; label: string }[]): Promise<PreTripItems>;
  /** Fetches the photo with the session and opens it. */
  openPreTripPhoto(checkId: string): Promise<void>;
  papers(filter: PaperFilter): Promise<PaperList>;
  setPaper(draft: { subject: PaperSubject; subjectId: string; paper: PaperKind; number?: string; expiresOn: string }): Promise<PaperRow>;
  setPaperScan(paperId: string, file: File): Promise<void>;
  /** Fetches the scan with the session and opens it. */
  openPaperScan(paperId: string): Promise<void>;
  vehicleLog(vehicleId: string, filter: LogFilter): Promise<VehicleLog>;
  addLogEntry(vehicleId: string, draft: LogEntryDraft): Promise<LogEntry>;
  stopChanges(filter: StopChangeFilter): Promise<StopChangeList>;
  approveStopChange(id: string): Promise<DeskStopChange>;
  rejectStopChange(id: string, reason: string): Promise<DeskStopChange>;
  endStopChange(id: string): Promise<DeskStopChange>;
  notRiding(filter: NotRidingFilter): Promise<NotRidingList>;
  markNotRiding(draft: { idempotencyKey: string; studentId: string; from: string; to: string; session: 'morning' | 'evening' | 'both'; reason?: string }): Promise<NotRidingRow>;
  cancelNotRiding(id: string): Promise<NotRidingRow>;
  overview(): Promise<TransportSnapshot>;
  manifest(routeId: string): Promise<Manifest>;
  addRoute(draft: RouteDraft): Promise<RouteView>;
  updateRoute(routeId: string, change: RouteChange): Promise<RouteView>;
  addStop(routeId: string, draft: StopDraft): Promise<StopView>;
  addVehicle(draft: VehicleDraft): Promise<VehicleView>;
  addCrew(draft: CrewDraft): Promise<CrewView>;
  /** Active drivers and attendants at one campus, from the transport permission alone (S4-API-20). */
  crew(branchId: string): Promise<CrewMember[]>;
  staff(q: string): Promise<StaffMember[]>;
  pupils(q: string): Promise<StudentSummary[]>;
  assign(stopId: string, studentId: string): Promise<AssignmentView>;
  /** Takes a pupil off their route: reads their assignment, then ends it. */
  unassign(studentId: string): Promise<AssignmentView>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 the vehicle is full, or the pupil is already on a route. */
export class TransportError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The transport API returned ${status}`);
    this.name = 'TransportError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new TransportError(0);
  }
}

export function apiTransportSource(client: ApiClient): TransportSource {
  return {
    async papers(filter) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/transport/papers', {
          params: {
            query: {
              ...(filter.subject ? { subject: filter.subject } : {}),
              ...(filter.state ? { state: filter.state } : {}),
              ...(filter.q.trim() ? { q: filter.q.trim() } : {}),
              page: filter.page,
              pageSize: filter.pageSize,
            },
          },
        }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async setPaper(draft) {
      const { data, error, response } = await reach(() => client.PUT('/v1/transport/papers', { body: draft }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async setPaperScan(paperId, file) {
      const form = new FormData();
      form.append('scan', file);
      const response = await reach(() => authedFetch(`/v1/transport/papers/${paperId}/scan`, { method: 'POST', body: form }));
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new TransportError(response.status, body?.message);
      }
    },
    async openPaperScan(paperId) {
      const response = await reach(() => authedFetch(`/v1/transport/papers/${paperId}/scan`));
      if (!response.ok) throw new TransportError(response.status);
      const url = URL.createObjectURL(await response.blob());
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    async vehicleLog(vehicleId, filter) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/transport/vehicles/{vehicleId}/log', {
          params: {
            path: { vehicleId },
            query: {
              ...(filter.from ? { from: filter.from } : {}),
              ...(filter.to ? { to: filter.to } : {}),
              page: filter.page,
              pageSize: filter.pageSize,
            },
          },
        }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async addLogEntry(vehicleId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/vehicles/{vehicleId}/log', { params: { path: { vehicleId } }, body: draft }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async stopChanges(filter) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/transport/stop-changes', {
          params: {
            query: {
              ...(filter.status ? { status: filter.status } : {}),
              ...(filter.from ? { from: filter.from } : {}),
              ...(filter.to ? { to: filter.to } : {}),
              page: filter.page,
              pageSize: filter.pageSize,
            },
          },
        }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async approveStopChange(stopChangeId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/stop-changes/{stopChangeId}/approve', { params: { path: { stopChangeId } }, body: {} }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async rejectStopChange(stopChangeId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/stop-changes/{stopChangeId}/reject', { params: { path: { stopChangeId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async endStopChange(stopChangeId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/stop-changes/{stopChangeId}/end', { params: { path: { stopChangeId } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async markNotRiding(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/transport/not-riding', { body: draft }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async cancelNotRiding(notRidingId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/not-riding/{notRidingId}/cancel', { params: { path: { notRidingId } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async notRiding(filter) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/transport/not-riding', {
          params: {
            query: {
              ...(filter.from ? { from: filter.from } : {}),
              ...(filter.to ? { to: filter.to } : {}),
              page: filter.page,
              pageSize: filter.pageSize,
            },
          },
        }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async openPreTripPhoto(checkId) {
      const response = await reach(() => authedFetch(`/v1/transport/pre-trip/checks/${checkId}/photo`));
      if (!response.ok) throw new TransportError(response.status);
      const url = URL.createObjectURL(await response.blob());
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    async preTripChecks(query) {
      const { data, response } = await reach(() => client.GET('/v1/transport/pre-trip/checks', { params: { query } }));
      if (!response.ok || !data) throw new TransportError(response.status);
      return data;
    },
    async preTripItems() {
      const { data, response } = await reach(() => client.GET('/v1/transport/pre-trip/items'));
      if (!response.ok || !data) throw new TransportError(response.status);
      return data;
    },
    async setPreTripItems(items) {
      const { data, error, response } = await reach(() => client.PUT('/v1/transport/pre-trip/items', { body: { items } }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async overview() {
      const [routes, vehicles] = await Promise.all([
        reach(() => client.GET('/v1/transport/routes', { params: { query: {} } })),
        reach(() => client.GET('/v1/transport/vehicles', { params: { query: {} } })),
      ]);
      for (const part of [routes, vehicles]) {
        if (!part.response.ok) throw new TransportError(part.response.status);
      }
      if (!routes.data || !vehicles.data) throw new TransportError(routes.response.status);
      return { routes: routes.data.items, vehicles: vehicles.data.items };
    },
    async manifest(routeId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/transport/routes/{routeId}/manifest', { params: { path: { routeId } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status);
      return data;
    },
    async addRoute(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/transport/routes', { body: draft }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async updateRoute(routeId, change) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/transport/routes/{routeId}', { params: { path: { routeId } }, body: change }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async addStop(routeId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/routes/{routeId}/stops', { params: { path: { routeId } }, body: draft }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async addVehicle(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/transport/vehicles', { body: draft }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async addCrew(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/transport/crew', { body: draft }));
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async staff(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/staff', { params: { query: { q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status);
      return data.items;
    },
    async crew(branchId) {
      // One call per duty, so a long list of drivers cannot crowd out the attendants.
      const ask = (duty: 'driver' | 'attendant') =>
        reach(() => client.GET('/v1/transport/crew', { params: { query: { duty, branchId, pageSize: 25 } } }));
      const [drivers, attendants] = await Promise.all([ask('driver'), ask('attendant')]);
      for (const part of [drivers, attendants]) {
        if (!part.response.ok || !part.data) throw new TransportError(part.response.status);
      }
      return [...(drivers.data?.items ?? []), ...(attendants.data?.items ?? [])];
    },
    async pupils(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/students', { params: { query: { q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status);
      return data.items;
    },
    async assign(stopId, studentId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/assignments', { body: { stopId, studentId } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
    async unassign(studentId) {
      const current = await reach(() =>
        client.GET('/v1/transport/students/{studentId}', { params: { path: { studentId } } }),
      );
      if (!current.response.ok || !current.data) throw new TransportError(current.response.status);
      const assignment = current.data.assignment;
      if (!assignment) throw new TransportError(409, 'This pupil is not on a route.');
      const { data, error, response } = await reach(() =>
        client.POST('/v1/transport/assignments/{assignmentId}/end', { params: { path: { assignmentId: assignment.id } } }),
      );
      if (!response.ok || !data) throw new TransportError(response.status, said(error));
      return data;
    },
  };
}
