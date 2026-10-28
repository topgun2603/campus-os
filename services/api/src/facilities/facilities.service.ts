import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import {
  actorLabel,
  CAMPUS,
  CampusReach,
  clean,
  escapeLike,
  isExclusionViolation,
  isUniqueViolation,
} from './facilities.shared';
import type {
  AssignTicket,
  BookingList,
  BookingListQuery,
  BookingView,
  BookSpace,
  CloseTicket,
  CreateSpace,
  FacilitiesCampusQuery,
  FacilitiesOverview,
  MaintenanceStaffList,
  RaiseTicket,
  RoomOptionList,
  SpaceList,
  SpaceView,
  StaffQuery,
  TicketListQuery,
  TicketPage,
  TicketView,
} from './facilities.dto';

const MAX_BOOKING_HOURS = 24;

interface TicketRow {
  id: string;
  branch_id: string;
  room_id: string | null;
  space_id: string | null;
  target_label: string;
  title: string;
  detail: string | null;
  priority: TicketView['priority'];
  closes_room: boolean;
  status: TicketView['status'];
  assigned_staff_id: string | null;
  assigned_staff_name: string | null;
  resolution: string | null;
  created_at: Date;
  closed_at: Date | null;
}

const TICKET_SELECT = `
  SELECT t.id, t.branch_id, t.room_id, t.space_id,
         coalesce(bl.name || ' / ' || r.label, sp.name) AS target_label,
         t.title, t.detail, t.priority, t.closes_room, t.status,
         t.assigned_staff_id, sf.full_name AS assigned_staff_name, t.resolution,
         t.created_at, t.closed_at
    FROM facility_ticket t
    LEFT JOIN hostel_room r ON r.tenant_id = t.tenant_id AND r.id = t.room_id
    LEFT JOIN hostel_block bl ON bl.tenant_id = r.tenant_id AND bl.id = r.block_id
    LEFT JOIN facility_space sp ON sp.tenant_id = t.tenant_id AND sp.id = t.space_id
    LEFT JOIN staff sf ON sf.tenant_id = t.tenant_id AND sf.id = t.assigned_staff_id`;

interface BookingRow {
  id: string;
  branch_id: string;
  space_id: string;
  space_name: string;
  starts_at: Date;
  ends_at: Date;
  purpose: string;
  status: 'booked' | 'cancelled';
  booked_by_label: string;
}

const BOOKING_SELECT = `
  SELECT b.id, b.branch_id, b.space_id, sp.name AS space_name, b.starts_at, b.ends_at, b.purpose,
         b.status, b.booked_by_label
    FROM facility_booking b
    JOIN facility_space sp ON sp.tenant_id = b.tenant_id AND sp.id = b.space_id`;

/**
 * Facilities (S4-API-05): maintenance jobs on hostel rooms and spaces, and
 * bookable spaces.
 *
 * **Nothing here names a child.** A job says "Block A / 204", never who sleeps
 * there, so the `facilities` module can go to an estates manager without the
 * hostel's allotments going with it. Who does what is a cell and a reach: R
 * reads, W raises a job and books a space, A assigns and closes jobs and
 * manages spaces; the campuses are where the caller's live grants work.
 *
 * **A space is booked once at a time.** The database refuses an overlapping
 * booking (an exclusion constraint on live bookings of one space, half open so
 * back-to-back is fine) and this service reports it as 409. A job closed or a
 * booking cancelled answers 409 the second time. Every write is audited in the
 * same transaction.
 */
@Injectable()
export class FacilitiesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reach: CampusReach,
  ) {}

  // ----------------------------------------------------------- reading

  async overview(tenantId: string, userId: string, query: FacilitiesCampusQuery): Promise<FacilitiesOverview> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Record<string, string>>(
        `SELECT
           (SELECT count(*) FROM facility_ticket t WHERE ${CAMPUS('t')} AND t.status <> 'closed') AS open_tickets,
           (SELECT count(*) FROM facility_ticket t WHERE ${CAMPUS('t')} AND t.status <> 'closed'
               AND t.priority = 'urgent') AS urgent_tickets,
           (SELECT count(DISTINCT t.room_id) FROM facility_ticket t WHERE ${CAMPUS('t')}
               AND t.status <> 'closed' AND t.closes_room) AS rooms_closed,
           (SELECT count(*) FROM facility_space sp WHERE ${CAMPUS('sp')}) AS spaces,
           (SELECT count(*) FROM facility_booking b WHERE ${CAMPUS('b')}
               AND b.status = 'booked' AND b.ends_at > now()) AS bookings`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      const r = rows[0] as Record<string, string>;
      return {
        openTickets: Number(r.open_tickets),
        urgentTickets: Number(r.urgent_tickets),
        roomsInMaintenance: Number(r.rooms_closed),
        spaces: Number(r.spaces),
        upcomingBookings: Number(r.bookings),
      };
    });
  }

  async listTickets(tenantId: string, userId: string, query: TicketListQuery): Promise<TicketPage> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const filter = query.status ?? 'active';
    return this.db.withTenant(tenantId, async (client) => {
      const where = `${CAMPUS('t')}
        AND (CASE $4::text
               WHEN 'active' THEN t.status <> 'closed'
               WHEN 'all' THEN true
               ELSE t.status = $4::text END)`;
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null, filter];
      const { rows: total } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM facility_ticket t WHERE ${where}`,
        args,
      );
      const { rows } = await client.query<TicketRow>(
        `${TICKET_SELECT} WHERE ${where}
          ORDER BY (t.status = 'closed'), (t.priority = 'urgent') DESC, t.created_at DESC, t.id
          LIMIT $5`,
        [...args, query.pageSize ?? 50],
      );
      return { items: rows.map(ticketOf), total: Number(total[0]?.n ?? 0) };
    });
  }

  /** The hostel's rooms by name only, so a job can be raised on one without reading who is in it. */
  async listRooms(tenantId: string, userId: string, query: FacilitiesCampusQuery): Promise<RoomOptionList> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; branch_id: string; label: string }>(
        `SELECT r.id, r.branch_id, bl.name || ' / ' || r.label AS label
           FROM hostel_room r JOIN hostel_block bl ON bl.tenant_id = r.tenant_id AND bl.id = r.block_id
          WHERE ${CAMPUS('r')} ORDER BY lower(bl.name), r.floor, r.label, r.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      return { items: rows.map((r) => ({ id: r.id, branchId: r.branch_id, label: r.label })) };
    });
  }

  async listSpaces(tenantId: string, userId: string, query: FacilitiesCampusQuery): Promise<SpaceList> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        branch_id: string;
        name: string;
        kind: string | null;
        capacity: number | null;
        bookable: boolean;
        upcoming: string;
      }>(
        `SELECT sp.id, sp.branch_id, sp.name, sp.kind, sp.capacity, sp.bookable,
                (SELECT count(*) FROM facility_booking b
                  WHERE b.tenant_id = sp.tenant_id AND b.space_id = sp.id
                    AND b.status = 'booked' AND b.ends_at > now()) AS upcoming
           FROM facility_space sp WHERE ${CAMPUS('sp')} ORDER BY lower(sp.name), sp.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      return {
        items: rows.map(
          (r): SpaceView => ({
            id: r.id,
            branchId: r.branch_id,
            name: r.name,
            kind: r.kind,
            capacity: r.capacity,
            bookable: r.bookable,
            upcomingBookings: Number(r.upcoming),
          }),
        ),
      };
    });
  }

  async listBookings(tenantId: string, userId: string, query: BookingListQuery): Promise<BookingList> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<BookingRow>(
        `${BOOKING_SELECT}
          WHERE ${CAMPUS('b')} AND b.status = 'booked' AND b.ends_at > coalesce($4::timestamptz, now())
            AND ($5::uuid IS NULL OR b.space_id = $5::uuid)
          ORDER BY b.starts_at, b.id LIMIT 200`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, query.from ?? null, query.spaceId ?? null],
      );
      return { items: rows.map(bookingOf) };
    });
  }

  /** People a job can be given to: four columns of the register, active staff at the campuses the caller works. */
  async searchStaff(tenantId: string, userId: string, query: StaffQuery): Promise<MaintenanceStaffList> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; full_name: string; employee_no: string; branch_id: string }>(
        `SELECT s.id, s.full_name, s.employee_no, s.branch_id FROM staff s
          WHERE ${CAMPUS('s')} AND s.status = 'active'
            AND ($4::text IS NULL OR s.full_name ILIKE $4 OR s.employee_no ILIKE $4)
          ORDER BY lower(s.full_name), s.id LIMIT 10`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, like],
      );
      return {
        items: rows.map((r) => ({
          id: r.id,
          displayName: r.full_name,
          staffCode: r.employee_no,
          branchId: r.branch_id,
        })),
      };
    });
  }

  // ----------------------------------------------------------- tickets

  async raiseTicket(tenantId: string, userId: string, body: RaiseTicket): Promise<TicketView> {
    if (Boolean(body.roomId) === Boolean(body.spaceId)) {
      throw new BadRequestException('Name the place by roomId or by spaceId, not both and not neither.');
    }
    if (body.closesRoom && !body.roomId) {
      throw new BadRequestException('Only a job on a hostel room can close it.');
    }
    const title = body.title.trim();
    if (!title) throw new BadRequestException('A job needs a title.');
    const target = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        body.roomId
          ? 'SELECT branch_id FROM hostel_room WHERE id = $1'
          : 'SELECT branch_id FROM facility_space WHERE id = $1',
        [body.roomId ?? body.spaceId],
      );
      return rows[0];
    });
    if (!target) throw new NotFoundException(body.roomId ? 'No such room.' : 'No such space.');
    await this.reach.mayWriteAt(tenantId, userId, target.branch_id, 'campus');
    const label = actorLabel();

    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO facility_ticket
           (tenant_id, branch_id, room_id, space_id, title, detail, priority, closes_room, raised_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          tenantId,
          target.branch_id,
          body.roomId ?? null,
          body.spaceId ?? null,
          title,
          clean(body.detail),
          body.priority ?? 'normal',
          body.closesRoom === true,
          label,
        ],
      );
      const view = await this.ticketById(client, (rows[0] as { id: string }).id);
      audit({
        action: 'facilities.ticket_raised',
        entityType: 'facility_ticket',
        entityId: view.id,
        branchId: view.branchId,
        summary: `A ${view.priority} job was raised on ${view.targetLabel}: ${view.title}`,
        after: { target: view.targetLabel, priority: view.priority, closesRoom: view.closesRoom },
      });
      return view;
    });
  }

  async assignTicket(tenantId: string, userId: string, ticketId: string, body: AssignTicket): Promise<TicketView> {
    const current = await this.ticketBranch(tenantId, ticketId);
    await this.reach.mayWriteAt(tenantId, userId, current, 'campus');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = await this.lockTicket(client, ticketId);
      if (before.status === 'closed') throw new ConflictException('This job is closed and cannot be assigned.');
      // The person must work at the job's own campus; anything else reads as not found.
      const { rows: staff } = await client.query<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM staff WHERE id = $1 AND branch_id = $2 AND status = 'active'",
        [body.staffId, current],
      );
      const person = staff[0];
      if (!person) throw new NotFoundException('No such member of staff at this campus.');
      await client.query(
        `UPDATE facility_ticket
            SET status = 'assigned', assigned_staff_id = $2, assigned_at = now(), assigned_by_label = $3
          WHERE id = $1`,
        [ticketId, person.id, label],
      );
      const view = await this.ticketById(client, ticketId);
      audit({
        action: 'facilities.ticket_assigned',
        entityType: 'facility_ticket',
        entityId: view.id,
        branchId: view.branchId,
        summary: `The job on ${view.targetLabel} was given to ${person.full_name}`,
        before: { status: before.status, assignedStaffId: before.assigned_staff_id },
        after: { status: 'assigned', assignedStaffId: person.id },
      });
      return view;
    });
  }

  async closeTicket(tenantId: string, userId: string, ticketId: string, body: CloseTicket): Promise<TicketView> {
    const resolution = body.resolution.trim();
    if (resolution.length < 3) throw new BadRequestException('Closing a job needs a note of what was done.');
    const branchId = await this.ticketBranch(tenantId, ticketId);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = await this.lockTicket(client, ticketId);
      if (before.status === 'closed') throw new ConflictException('This job was already closed.');
      await client.query(
        `UPDATE facility_ticket SET status = 'closed', closed_at = now(), resolution = $2, closed_by_label = $3
          WHERE id = $1`,
        [ticketId, resolution, label],
      );
      const view = await this.ticketById(client, ticketId);
      audit({
        action: 'facilities.ticket_closed',
        entityType: 'facility_ticket',
        entityId: view.id,
        branchId: view.branchId,
        summary: `The job on ${view.targetLabel} was closed: ${view.title}`,
        reason: resolution,
        before: { status: before.status },
        after: { status: 'closed', roomReleased: before.closes_room },
      });
      return view;
    });
  }

  // ------------------------------------------------- spaces and bookings

  async createSpace(tenantId: string, userId: string, body: CreateSpace): Promise<SpaceView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A space needs a name.');
    await this.reach.mayWriteAt(tenantId, userId, body.branchId, 'campus');
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO facility_space (tenant_id, branch_id, name, kind, capacity, bookable)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [tenantId, body.branchId, name, clean(body.kind), body.capacity ?? null, body.bookable !== false],
        );
        const id = (rows[0] as { id: string }).id;
        audit({
          action: 'facilities.space_added',
          entityType: 'facility_space',
          entityId: id,
          branchId: body.branchId,
          summary: `${name} was added to the spaces`,
          after: { name, kind: clean(body.kind), capacity: body.capacity ?? null, bookable: body.bookable !== false },
        });
        return {
          id,
          branchId: body.branchId,
          name,
          kind: clean(body.kind),
          capacity: body.capacity ?? null,
          bookable: body.bookable !== false,
          upcomingBookings: 0,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'facility_space_name_unique')) {
        throw new ConflictException('This campus already has a space with that name.');
      }
      throw error;
    }
  }

  async book(tenantId: string, userId: string, body: BookSpace): Promise<BookingView> {
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('startsAt and endsAt must be real instants.');
    }
    if (endsAt <= startsAt) throw new BadRequestException('A booking must end after it starts.');
    if (endsAt.getTime() - startsAt.getTime() > MAX_BOOKING_HOURS * 3_600_000) {
      throw new BadRequestException(`A booking is at most ${MAX_BOOKING_HOURS} hours.`);
    }
    if (endsAt <= new Date()) throw new BadRequestException('A booking cannot be wholly in the past.');
    const purpose = body.purpose.trim();
    if (!purpose) throw new BadRequestException('A booking needs a purpose.');

    const space = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; name: string; bookable: boolean }>(
        'SELECT branch_id, name, bookable FROM facility_space WHERE id = $1',
        [body.spaceId],
      );
      return rows[0];
    });
    if (!space) throw new NotFoundException('No such space at this school.');
    await this.reach.mayWriteAt(tenantId, userId, space.branch_id, 'campus');
    const label = actorLabel();

    try {
      return await this.db.mutate(async (client, audit) => {
        // Lock the space so two bookings of it queue; the constraint is the rule behind this.
        const { rows: locked } = await client.query<{ bookable: boolean }>(
          'SELECT bookable FROM facility_space WHERE id = $1 FOR UPDATE',
          [body.spaceId],
        );
        if (!locked[0]?.bookable) throw new ConflictException(`${space.name} is not open for booking.`);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO facility_booking
             (tenant_id, branch_id, space_id, starts_at, ends_at, purpose, booked_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [tenantId, space.branch_id, body.spaceId, startsAt, endsAt, purpose, label],
        );
        const view = await this.bookingById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'facilities.space_booked',
          entityType: 'facility_booking',
          entityId: view.id,
          branchId: view.branchId,
          summary: `${view.spaceName} was booked for ${view.purpose}`,
          after: { spaceId: view.spaceId, startsAt: view.startsAt, endsAt: view.endsAt },
        });
        return view;
      });
    } catch (error) {
      if (isExclusionViolation(error, 'facility_booking_no_overlap')) {
        throw new ConflictException(`${space.name} is already booked at that time.`);
      }
      throw error;
    }
  }

  async cancelBooking(tenantId: string, userId: string, bookingId: string): Promise<BookingView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM facility_booking WHERE id = $1', [
        bookingId,
      ]);
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such booking at this school.');
    await this.reach.mayWriteAt(tenantId, userId, found.branch_id, 'campus');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: string }>(
        'SELECT status FROM facility_booking WHERE id = $1 FOR UPDATE',
        [bookingId],
      );
      if (rows[0]?.status === 'cancelled') throw new ConflictException('This booking was already cancelled.');
      await client.query(
        "UPDATE facility_booking SET status = 'cancelled', cancelled_at = now(), cancelled_by_label = $2 WHERE id = $1",
        [bookingId, label],
      );
      const view = await this.bookingById(client, bookingId);
      audit({
        action: 'facilities.booking_cancelled',
        entityType: 'facility_booking',
        entityId: view.id,
        branchId: view.branchId,
        summary: `The booking of ${view.spaceName} for ${view.purpose} was cancelled`,
        before: { status: 'booked' },
        after: { status: 'cancelled' },
      });
      return view;
    });
  }

  // ----------------------------------------------------------- helpers

  private async ticketBranch(tenantId: string, ticketId: string): Promise<string> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM facility_ticket WHERE id = $1', [
        ticketId,
      ]);
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such job at this school.');
    return row.branch_id;
  }

  private async lockTicket(
    client: PoolClient,
    ticketId: string,
  ): Promise<{ status: TicketView['status']; assigned_staff_id: string | null; closes_room: boolean }> {
    const { rows } = await client.query<{
      status: TicketView['status'];
      assigned_staff_id: string | null;
      closes_room: boolean;
    }>('SELECT status, assigned_staff_id, closes_room FROM facility_ticket WHERE id = $1 FOR UPDATE', [ticketId]);
    if (!rows[0]) throw new NotFoundException('No such job at this school.');
    return rows[0];
  }

  private async ticketById(client: PoolClient, id: string): Promise<TicketView> {
    const { rows } = await client.query<TicketRow>(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
    return ticketOf(rows[0] as TicketRow);
  }

  private async bookingById(client: PoolClient, id: string): Promise<BookingView> {
    const { rows } = await client.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
    return bookingOf(rows[0] as BookingRow);
  }
}

function ticketOf(r: TicketRow): TicketView {
  return {
    id: r.id,
    branchId: r.branch_id,
    targetKind: r.room_id ? 'room' : 'space',
    targetId: (r.room_id ?? r.space_id) as string,
    targetLabel: r.target_label,
    title: r.title,
    detail: r.detail,
    priority: r.priority,
    closesRoom: r.closes_room,
    status: r.status,
    assignedStaffId: r.assigned_staff_id,
    assignedStaffName: r.assigned_staff_name,
    resolution: r.resolution,
    raisedAt: r.created_at.toISOString(),
    closedAt: r.closed_at ? r.closed_at.toISOString() : null,
  };
}

function bookingOf(r: BookingRow): BookingView {
  return {
    id: r.id,
    branchId: r.branch_id,
    spaceId: r.space_id,
    spaceName: r.space_name,
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at.toISOString(),
    purpose: r.purpose,
    status: r.status,
    bookedBy: r.booked_by_label,
  };
}
