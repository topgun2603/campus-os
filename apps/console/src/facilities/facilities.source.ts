import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Facilities and hostel, from `/v1/hostel` and `/v1/facilities` (S4-API-05; the
 * screen is S4-WEB-04).
 *
 * Who sleeps in which bed is child-safety data: the grid and the pupil picker
 * are the `hostel` module's alone, and the maintenance and spaces halves are
 * `facilities`, which names no child. The API enforces both; this file only
 * says what to ask for.
 *
 * `error` is read for the API's own sentence on a 400, 403 or 409, which the
 * contract does not enumerate in full - "already allotted" is the API's to say.
 */
export type HostelGrid = components['schemas']['HostelGrid'];
export type BlockView = components['schemas']['BlockView'];
export type RoomView = components['schemas']['RoomView'];
export type BedView = components['schemas']['BedView'];
export type HostelPupil = components['schemas']['HostelPupil'];
export type AllotmentView = components['schemas']['AllotmentView'];
export type FacilitiesOverview = components['schemas']['FacilitiesOverview'];
export type TicketPage = components['schemas']['TicketPage'];
export type TicketView = components['schemas']['TicketView'];
export type SpaceView = components['schemas']['SpaceView'];
export type BookingView = components['schemas']['BookingView'];
export type RoomOption = components['schemas']['RoomOption'];
export type MaintenanceStaff = components['schemas']['MaintenanceStaff'];
export type TicketFilter = 'active' | 'open' | 'assigned' | 'closed' | 'all';
export type BlockKind = 'boys' | 'girls' | 'mixed';
export type TicketPriority = 'low' | 'normal' | 'urgent';

export interface BlockDraft {
  branchId: string;
  name: string;
  kind: BlockKind;
}

export interface RoomDraft {
  label: string;
  floor: number;
  beds: string[];
}

export interface TicketDraft {
  /** A hostel room or a space: exactly one. */
  target: { kind: 'room' | 'space'; id: string };
  title: string;
  detail?: string;
  priority: TicketPriority;
  closesRoom: boolean;
}

export interface SpaceDraft {
  branchId: string;
  name: string;
  kind?: string;
  capacity?: number;
  bookable: boolean;
}

export interface BookingDraft {
  spaceId: string;
  startsAt: string;
  endsAt: string;
  purpose: string;
}

/** What the maintenance half shows at once. */
export interface MaintenanceSnapshot {
  overview: FacilitiesOverview;
  tickets: TicketPage;
  rooms: RoomOption[];
  spaces: SpaceView[];
}

/** What the spaces half shows at once. */
export interface SpacesSnapshot {
  spaces: SpaceView[];
  bookings: BookingView[];
}

export interface FacilitiesSource {
  // hostel (module `hostel`)
  grid(): Promise<HostelGrid>;
  pupils(q: string): Promise<HostelPupil[]>;
  addBlock(draft: BlockDraft): Promise<BlockView>;
  addRoom(blockId: string, draft: RoomDraft): Promise<RoomView>;
  allot(bedId: string, studentId: string): Promise<AllotmentView>;
  vacate(allotmentId: string, note: string): Promise<AllotmentView>;
  // maintenance (module `facilities`)
  maintenance(filter: TicketFilter): Promise<MaintenanceSnapshot>;
  tickets(filter: TicketFilter): Promise<TicketPage>;
  staff(q: string): Promise<MaintenanceStaff[]>;
  raise(draft: TicketDraft): Promise<TicketView>;
  assign(ticketId: string, staffId: string): Promise<TicketView>;
  close(ticketId: string, resolution: string): Promise<TicketView>;
  // spaces (module `facilities`)
  spaces(): Promise<SpacesSnapshot>;
  addSpace(draft: SpaceDraft): Promise<SpaceView>;
  book(draft: BookingDraft): Promise<BookingView>;
  cancelBooking(bookingId: string): Promise<BookingView>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 the bed, job or time is not as it was thought. */
export class FacilitiesError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The facilities API returned ${status}`);
    this.name = 'FacilitiesError';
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
    throw new FacilitiesError(0);
  }
}

export function apiFacilitiesSource(client: ApiClient): FacilitiesSource {
  const tickets = async (filter: TicketFilter): Promise<TicketPage> => {
    const { data, response } = await reach(() =>
      client.GET('/v1/facilities/tickets', { params: { query: { status: filter, pageSize: 50 } } }),
    );
    if (!response.ok || !data) throw new FacilitiesError(response.status);
    return data;
  };
  return {
    async grid() {
      const { data, response } = await reach(() => client.GET('/v1/hostel/grid'));
      if (!response.ok || !data) throw new FacilitiesError(response.status);
      return data;
    },
    async pupils(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/hostel/pupils', { params: { query: { query: q, unallottedOnly: true, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status);
      return data.items;
    },
    async addBlock(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/hostel/blocks', { body: draft }));
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async addRoom(blockId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/hostel/blocks/{blockId}/rooms', { params: { path: { blockId } }, body: draft }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async allot(bedId, studentId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/hostel/allotments', { body: { bedId, studentId } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async vacate(allotmentId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/hostel/allotments/{allotmentId}/vacate', {
          params: { path: { allotmentId } },
          body: note.trim() ? { note: note.trim() } : {},
        }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    tickets,
    async maintenance(filter) {
      const [overview, list, rooms, spaces] = await Promise.all([
        reach(() => client.GET('/v1/facilities/overview')),
        tickets(filter),
        reach(() => client.GET('/v1/facilities/rooms')),
        reach(() => client.GET('/v1/facilities/spaces')),
      ]);
      for (const part of [overview, rooms, spaces]) {
        if (!part.response.ok) throw new FacilitiesError(part.response.status);
      }
      if (!overview.data || !rooms.data || !spaces.data) throw new FacilitiesError(overview.response.status);
      return { overview: overview.data, tickets: list, rooms: rooms.data.items, spaces: spaces.data.items };
    },
    async staff(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/facilities/staff', { params: { query: { query: q } } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status);
      return data.items;
    },
    async raise(draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/facilities/tickets', {
          body: {
            ...(draft.target.kind === 'room' ? { roomId: draft.target.id } : { spaceId: draft.target.id }),
            title: draft.title,
            ...(draft.detail ? { detail: draft.detail } : {}),
            priority: draft.priority,
            closesRoom: draft.closesRoom,
          },
        }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async assign(ticketId, staffId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/facilities/tickets/{ticketId}/assign', { params: { path: { ticketId } }, body: { staffId } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async close(ticketId, resolution) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/facilities/tickets/{ticketId}/close', { params: { path: { ticketId } }, body: { resolution } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async spaces() {
      const [spaces, bookings] = await Promise.all([
        reach(() => client.GET('/v1/facilities/spaces')),
        reach(() => client.GET('/v1/facilities/bookings')),
      ]);
      for (const part of [spaces, bookings]) {
        if (!part.response.ok) throw new FacilitiesError(part.response.status);
      }
      if (!spaces.data || !bookings.data) throw new FacilitiesError(spaces.response.status);
      return { spaces: spaces.data.items, bookings: bookings.data.items };
    },
    async addSpace(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/facilities/spaces', { body: draft }));
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async book(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/facilities/bookings', { body: draft }));
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
    async cancelBooking(bookingId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/facilities/bookings/{bookingId}/cancel', { params: { path: { bookingId } } }),
      );
      if (!response.ok || !data) throw new FacilitiesError(response.status, said(error));
      return data;
    },
  };
}
