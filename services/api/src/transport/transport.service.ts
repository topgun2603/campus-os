import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService, isSupportSession } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { actorLabel, escapeLike, isUniqueViolation } from '../facilities/facilities.shared';
import type {
  AssignPupil,
  AssignmentView,
  BoardingKind,
  BoardingView,
  CreateCrew,
  CreateRoute,
  CreateStop,
  CreateVehicle,
  CrewList,
  CrewSearchQuery,
  CrewView,
  Manifest,
  ManifestStop,
  PaperCheck,
  PaperState,
  PupilTransport,
  RecordBoarding,
  RecordedBoarding,
  RouteList,
  RouteVehicle,
  RouteView,
  StopView,
  TransportCampusQuery,
  UpdateRoute,
  VehicleKind,
  VehicleList,
  VehicleView,
} from './transport.dto';
import type { NotRidingToday } from './riding.dto';

export const NOT_ON_ROUTE = 'Not permitted on this route.';
const NOT_AT_CAMPUS = 'Not permitted at this campus.';

/** A paper due within this many days is flagged due_soon. */
const DUE_SOON_DAYS = 30;

/** The levels that satisfy a requirement: A implies W implies R. */
const AT_LEAST = { R: ['R', 'W', 'A'], W: ['W', 'A'] } as const;

interface VehicleRow {
  id: string;
  branch_id: string;
  registration_no: string;
  kind: VehicleKind;
  capacity: number;
  status: 'active' | 'retired';
  fitness: string;
  permit: string;
  insurance: string;
}

interface StopRow {
  id: string;
  route_id: string;
  seq: number;
  name: string;
  lat: number;
  lng: number;
  radius_m: number;
  pickup_at: string | null;
  drop_at: string | null;
}

interface BoardingRow {
  id: string;
  route_id: string;
  stop_id: string;
  stop_name: string;
  student_id: string;
  kind: BoardingKind;
  occurred_at: Date;
  service_date: string;
  inside_geofence: boolean | null;
}

const VEHICLE_SELECT = `
  SELECT v.id, v.branch_id, v.registration_no, v.kind, v.capacity, v.status,
         to_char(v.fitness_expires_on, 'YYYY-MM-DD') AS fitness,
         to_char(v.permit_expires_on, 'YYYY-MM-DD') AS permit,
         to_char(v.insurance_expires_on, 'YYYY-MM-DD') AS insurance
    FROM transport_vehicle v`;

const STOP_SELECT = `
  SELECT st.id, st.route_id, st.seq, st.name, st.lat::float8 AS lat, st.lng::float8 AS lng, st.radius_m,
         to_char(st.pickup_at, 'HH24:MI') AS pickup_at, to_char(st.drop_at, 'HH24:MI') AS drop_at
    FROM transport_stop st`;

const BOARDING_SELECT = `
  SELECT b.id, b.route_id, b.stop_id, st.name AS stop_name, b.student_id, b.kind, b.occurred_at,
         to_char(b.service_date, 'YYYY-MM-DD') AS service_date, b.inside_geofence
    FROM transport_boarding b
    JOIN transport_stop st ON st.tenant_id = b.tenant_id AND st.id = b.stop_id`;

const ASSIGNMENT_SELECT = `
  SELECT a.id, a.branch_id, a.student_id, s.full_name AS student_name, a.route_id, r.code AS route_code,
         a.stop_id, st.name AS stop_name,
         to_char(a.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(a.ends_on, 'YYYY-MM-DD') AS ends_on
    FROM transport_assignment a
    JOIN student s ON s.tenant_id = a.tenant_id AND s.id = a.student_id
    JOIN transport_route r ON r.tenant_id = a.tenant_id AND r.id = a.route_id
    JOIN transport_stop st ON st.tenant_id = a.tenant_id AND st.id = a.stop_id`;

/** The capacity triggers in 0148 name this constraint. */
const isOverCapacity = (error: unknown): boolean => {
  const e = error as { code?: string; constraint?: string; message?: string } | undefined;
  return e?.code === '23514' && (e.constraint === 'transport_vehicle_capacity' || !!e.message?.startsWith('transport_vehicle_capacity'));
};

/**
 * Transport (S4-TRA-01): vehicles, crew, routes, stops with geofences, pupils
 * assigned to stops, and boarding events.
 *
 * **Where a child is, and when, is child-safety data.** Every route needs the
 * transport module. On top of that:
 *
 *   - Structure (vehicles, crew, routes, stops) and assignments are read and
 *     written at the campuses whose pupils the caller's transport grants reach
 *     whole. A grant narrowed to sections, children or a route reaches none.
 *   - A route's manifest, and recording a boarding on it, are for a grant that
 *     reaches the route's campus whole, or for its own crew: a driver or
 *     attendant whose staff record is on the route and who holds transport
 *     through a grant scoped {"own_route": true}. The manifest is only ever
 *     today's.
 *   - One pupil's stop and today's boardings are reached as the pupil is - the
 *     guard asks, so a guardian reads their own child's and no other.
 *
 * **A replayed tap is one event.** The idempotency key is unique per school;
 * a replay answers the first event with `replayed: true` and writes nothing.
 *
 * **Seats are a rule.** Assigning a pupil to a full vehicle, or swapping in a
 * vehicle smaller than the load, is 409 - and 0148's triggers refuse it even
 * if two clerks race. A lapsed fitness, permit or insurance date is flagged on
 * the vehicle and on every route it runs.
 *
 * Every write is audited in its own transaction.
 */
@Injectable()
export class TransportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  today(): string {
    return schoolDay(new Date());
  }

  // ---------------------------------------------------------------- reach

  /** The campuses whose pupils the caller's transport grants reach whole. */
  async campuses(tenantId: string, userId: string): Promise<{ everyone: boolean; branchIds: string[] }> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: [...scope.branchIds] };
  }

  private async mayWriteAt(tenantId: string, userId: string, branchId: string): Promise<void> {
    const reach = await this.campuses(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
  }

  /**
   * The routes this caller crews and may act on at `level`: their staff
   * record is the route's driver or attendant, and a live grant scoped
   * own_route, at the route's campus or across the school, carries transport.
   */
  private async crewedRoutes(client: PoolClient, userId: string, level: 'R' | 'W'): Promise<string[]> {
    if (isSupportSession()) return [];
    const { rows } = await client.query<{ id: string }>(
      `SELECT DISTINCT r.id
         FROM transport_route r
         JOIN transport_crew c ON c.tenant_id = r.tenant_id AND c.id IN (r.driver_id, r.attendant_id)
                              AND c.status = 'active'
         JOIN staff sf ON sf.tenant_id = c.tenant_id AND sf.id = c.staff_id
        WHERE sf.user_id = $1 AND r.status = 'active'
          AND EXISTS (
            SELECT 1 FROM role_grant g
              JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
             WHERE g.user_id = $1
               AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
               AND (g.scope -> 'own_route')::boolean IS TRUE
               AND (g.branch_id IS NULL OR g.branch_id = r.branch_id)
               AND p.module = 'transport' AND p.level = ANY ($2::text[])
               AND app_tenant_has_module(g.tenant_id, 'transport'))`,
      [userId, AT_LEAST[level]],
    );
    return rows.map((r) => r.id);
  }

  /** Whether the caller reaches this route's pupils: its campus whole, or as its crew. Trips ask it too. */
  async mayActOnRoute(
    tenantId: string,
    userId: string,
    routeId: string,
    level: 'R' | 'W',
  ): Promise<{ branch_id: string; code: string; name: string; status: string }> {
    const reach = await this.campuses(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; code: string; name: string; status: string }>(
        'SELECT branch_id, code, name, status FROM transport_route WHERE id = $1',
        [routeId],
      );
      const route = rows[0];
      // Another school's route, one never issued and one out of reach answer alike.
      if (!route) throw new ForbiddenException(NOT_ON_ROUTE);
      if (reach.everyone || reach.branchIds.includes(route.branch_id)) return route;
      const crewed = await this.crewedRoutes(client, userId, level);
      if (!crewed.includes(routeId)) throw new ForbiddenException(NOT_ON_ROUTE);
      return route;
    });
  }

  // ------------------------------------------------------------- vehicles

  async vehicles(tenantId: string, userId: string, query: TransportCampusQuery): Promise<VehicleList> {
    const reach = await this.campuses(tenantId, userId);
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<VehicleRow>(
        `${VEHICLE_SELECT}
          WHERE ($1::boolean OR v.branch_id = ANY ($2::uuid[])) AND ($3::uuid IS NULL OR v.branch_id = $3::uuid)
          ORDER BY v.registration_no`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      return { items: rows.map((r) => vehicleView(r, today)) };
    });
  }

  async createVehicle(tenantId: string, userId: string, body: CreateVehicle): Promise<VehicleView> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const registration = body.registrationNo.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[A-Z0-9]{4,15}$/.test(registration)) {
      throw new BadRequestException('A registration number is 4 to 15 letters and digits.');
    }
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity,
                                          fitness_expires_on, permit_expires_on, insurance_expires_on)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            tenantId,
            body.branchId,
            registration,
            body.kind,
            body.capacity,
            body.fitnessExpiresOn,
            body.permitExpiresOn,
            body.insuranceExpiresOn,
          ],
        );
        const { rows: found } = await client.query<VehicleRow>(`${VEHICLE_SELECT} WHERE v.id = $1`, [rows[0]?.id]);
        const view = vehicleView(found[0] as VehicleRow, this.today());
        audit({
          action: 'transport.vehicle_added',
          entityType: 'transport_vehicle',
          entityId: view.id,
          branchId: view.branchId,
          summary: `${view.registrationNo} (${view.kind}, ${view.capacity} seats) was added`,
          after: { registrationNo: view.registrationNo, capacity: view.capacity, papers: view.papers, flags: view.flags },
        });
        return view;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'transport_vehicle_registration_unique')) {
        throw new ConflictException('This school already has a vehicle with that registration.');
      }
      throw error;
    }
  }

  // ----------------------------------------------------------------- crew

  async createCrew(tenantId: string, userId: string, body: CreateCrew): Promise<CrewView> {
    const staff = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; full_name: string }>(
        'SELECT branch_id, full_name FROM staff WHERE id = $1',
        [body.staffId],
      );
      return rows[0];
    });
    if (!staff) throw new NotFoundException('No such member of staff at this school.');
    await this.mayWriteAt(tenantId, userId, staff.branch_id);
    const licenceNo = body.duty === 'driver' ? (body.licenceNo?.trim() ?? '') : (body.licenceNo?.trim() || null);
    if (body.duty === 'driver' && (!licenceNo || !body.licenceExpiresOn)) {
      throw new BadRequestException('A driver needs a licence number and its expiry date.');
    }
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string; licence_expires_on: string | null }>(
          `INSERT INTO transport_crew (tenant_id, branch_id, staff_id, duty, licence_no, licence_expires_on)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, to_char(licence_expires_on, 'YYYY-MM-DD') AS licence_expires_on`,
          [tenantId, staff.branch_id, body.staffId, body.duty, licenceNo, body.licenceExpiresOn ?? null],
        );
        const row = rows[0] as { id: string; licence_expires_on: string | null };
        audit({
          action: 'transport.crew_added',
          entityType: 'transport_crew',
          entityId: row.id,
          branchId: staff.branch_id,
          summary: `${staff.full_name} was added to transport as ${body.duty === 'driver' ? 'a driver' : 'an attendant'}`,
          after: { staffId: body.staffId, duty: body.duty, licenceExpiresOn: row.licence_expires_on },
        });
        return {
          id: row.id,
          branchId: staff.branch_id,
          staffId: body.staffId,
          name: staff.full_name,
          duty: body.duty,
          licenceNo,
          licenceExpiresOn: row.licence_expires_on,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'transport_crew_one_duty_each')) {
        throw new ConflictException(`${staff.full_name} is already on transport with that duty.`);
      }
      throw error;
    }
  }

  /**
   * Active drivers and attendants at the campuses the caller reaches whole,
   * for the route form's pickers. Name, duty, licence expiry and campus only:
   * no licence number, nothing from the staff or HR register.
   */
  async searchCrew(tenantId: string, userId: string, query: CrewSearchQuery): Promise<CrewList> {
    const reach = await this.campuses(tenantId, userId);
    const text = query.query?.trim() || null;
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        name: string;
        duty: CrewView['duty'];
        licence_expires_on: string | null;
        branch_id: string;
        branch_name: string;
      }>(
        `SELECT c.id, sf.full_name AS name, c.duty,
                to_char(c.licence_expires_on, 'YYYY-MM-DD') AS licence_expires_on,
                c.branch_id, b.name AS branch_name
           FROM transport_crew c
           JOIN staff sf ON sf.tenant_id = c.tenant_id AND sf.id = c.staff_id
           JOIN branch b ON b.tenant_id = c.tenant_id AND b.id = c.branch_id
          WHERE c.status = 'active'
            AND ($1::boolean OR c.branch_id = ANY ($2::uuid[]))
            AND ($3::uuid IS NULL OR c.branch_id = $3::uuid)
            AND ($4::text IS NULL OR c.duty = $4::text)
            AND ($5::text IS NULL OR sf.full_name ILIKE $5)
          ORDER BY lower(sf.full_name), c.duty, c.id LIMIT $6`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, query.duty ?? null, like, query.pageSize ?? 10],
      );
      return {
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          duty: r.duty,
          licenceExpiresOn: r.licence_expires_on,
          branchId: r.branch_id,
          branchName: r.branch_name,
        })),
      };
    });
  }

  // --------------------------------------------------------------- routes

  async routes(tenantId: string, userId: string, query: TransportCampusQuery): Promise<RouteList> {
    const reach = await this.campuses(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      // A crew member who reaches no campus still finds the routes they crew.
      const crewed = reach.everyone ? [] : await this.crewedRoutes(client, userId, 'R');
      const { rows } = await client.query<{ id: string }>(
        `SELECT r.id FROM transport_route r
          WHERE ($1::boolean OR r.branch_id = ANY ($2::uuid[]) OR r.id = ANY ($4::uuid[]))
            AND ($3::uuid IS NULL OR r.branch_id = $3::uuid)
          ORDER BY r.code, r.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, crewed],
      );
      return { items: await this.routeViews(client, rows.map((r) => r.id)) };
    });
  }

  async createRoute(tenantId: string, userId: string, body: CreateRoute): Promise<RouteView> {
    const code = body.code.trim();
    const name = body.name.trim();
    if (!code || !name) throw new BadRequestException('A route needs a code and a name.');
    await this.mayWriteAt(tenantId, userId, body.branchId);
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id, driver_id, attendant_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [tenantId, body.branchId, code, name, body.vehicleId ?? null, body.driverId ?? null, body.attendantId ?? null],
        );
        const [view] = await this.routeViews(client, [(rows[0] as { id: string }).id]);
        const route = view as RouteView;
        audit({
          action: 'transport.route_added',
          entityType: 'transport_route',
          entityId: route.id,
          branchId: route.branchId,
          summary: `Route ${route.code} (${route.name}) was added`,
          after: {
            code: route.code,
            name: route.name,
            vehicleId: body.vehicleId ?? null,
            driverId: body.driverId ?? null,
            attendantId: body.attendantId ?? null,
          },
        });
        return route;
      });
    } catch (error) {
      this.routeRefusal(error);
      throw error;
    }
  }

  async updateRoute(tenantId: string, userId: string, routeId: string, body: UpdateRoute): Promise<RouteView> {
    const route = await this.routeAt(tenantId, routeId);
    await this.mayWriteAt(tenantId, userId, route.branch_id);
    const changes: Array<[string, string | null]> = [];
    if (body.vehicleId !== undefined) changes.push(['vehicle_id', body.vehicleId]);
    if (body.driverId !== undefined) changes.push(['driver_id', body.driverId]);
    if (body.attendantId !== undefined) changes.push(['attendant_id', body.attendantId]);
    if (!changes.length) throw new BadRequestException('Nothing to change.');
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: before } = await client.query<{ vehicle_id: string | null; driver_id: string | null; attendant_id: string | null }>(
          'SELECT vehicle_id, driver_id, attendant_id FROM transport_route WHERE id = $1 FOR UPDATE',
          [routeId],
        );
        // Column names come from the fixed list above, never from the request.
        const sets = changes.map(([column], i) => `${column} = $${i + 2}`).join(', ');
        await client.query(`UPDATE transport_route SET ${sets} WHERE id = $1`, [routeId, ...changes.map(([, v]) => v)]);
        const [view] = await this.routeViews(client, [routeId]);
        audit({
          action: 'transport.route_changed',
          entityType: 'transport_route',
          entityId: routeId,
          branchId: route.branch_id,
          summary: `Route ${route.code}'s vehicle or crew was changed`,
          before: before[0],
          after: Object.fromEntries(changes),
        });
        return view as RouteView;
      });
    } catch (error) {
      this.routeRefusal(error);
      throw error;
    }
  }

  async addStop(tenantId: string, userId: string, routeId: string, body: CreateStop): Promise<StopView> {
    const route = await this.routeAt(tenantId, routeId);
    await this.mayWriteAt(tenantId, userId, route.branch_id);
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A stop needs a name.');
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_stop (tenant_id, branch_id, route_id, seq, name, lat, lng, radius_m, pickup_at, drop_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            tenantId,
            route.branch_id,
            routeId,
            body.seq,
            name,
            body.lat,
            body.lng,
            body.radiusM ?? 100,
            body.pickupAt ?? null,
            body.dropAt ?? null,
          ],
        );
        const { rows: found } = await client.query<StopRow>(`${STOP_SELECT} WHERE st.id = $1`, [rows[0]?.id]);
        const stop = stopView(found[0] as StopRow);
        audit({
          action: 'transport.stop_added',
          entityType: 'transport_stop',
          entityId: stop.id,
          branchId: route.branch_id,
          summary: `Stop ${stop.seq} (${stop.name}) was added to route ${route.code}`,
          after: stop,
        });
        return stop;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'transport_stop_seq_unique')) {
        throw new ConflictException('This route already has a stop at that place in its order.');
      }
      throw error;
    }
  }

  // ---------------------------------------------------------- assignments

  async assign(tenantId: string, userId: string, body: AssignPupil): Promise<AssignmentView> {
    const stop = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; route_id: string; route_status: string }>(
        `SELECT st.branch_id, st.route_id, r.status AS route_status
           FROM transport_stop st JOIN transport_route r ON r.tenant_id = st.tenant_id AND r.id = st.route_id
          WHERE st.id = $1`,
        [body.stopId],
      );
      return rows[0];
    });
    if (!stop) throw new NotFoundException('No such stop at this school.');
    await this.mayWriteAt(tenantId, userId, stop.branch_id);
    if (stop.route_status !== 'active') throw new ConflictException('That route is retired.');
    const label = actorLabel();
    const today = this.today();

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: pupils } = await client.query<{ full_name: string; status: string }>(
          'SELECT full_name, status FROM student WHERE id = $1 AND branch_id = $2',
          [body.studentId, stop.branch_id],
        );
        const pupil = pupils[0];
        if (!pupil) throw new NotFoundException('No such pupil at this campus.');
        if (pupil.status !== 'enrolled') throw new ConflictException(`${pupil.full_name} is not enrolled.`);

        const { rows: seats } = await client.query<{ capacity: number | null; riders: number; registration_no: string | null }>(
          `SELECT v.capacity, v.registration_no,
                  (SELECT count(*)::int FROM transport_assignment a
                    WHERE a.tenant_id = r.tenant_id AND a.route_id = r.id AND a.ends_on IS NULL) AS riders
             FROM transport_route r
             LEFT JOIN transport_vehicle v ON v.tenant_id = r.tenant_id AND v.id = r.vehicle_id
            WHERE r.id = $1 FOR UPDATE OF r`,
          [stop.route_id],
        );
        const seat = seats[0];
        if (seat?.capacity != null && seat.riders >= seat.capacity) {
          throw new ConflictException(
            `${seat.registration_no} has ${seat.capacity} seats and all of them are taken on this route.`,
          );
        }

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [tenantId, stop.branch_id, body.studentId, stop.route_id, body.stopId, today, label],
        );
        const view = await this.assignmentById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'transport.pupil_assigned',
          entityType: 'transport_assignment',
          entityId: view.id,
          branchId: view.branchId,
          summary: `${view.studentName} was assigned to route ${view.routeCode}, stop ${view.stopName}`,
          after: { studentId: view.studentId, routeId: view.routeId, stopId: view.stopId, startsOn: view.startsOn },
        });
        return view;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'transport_assignment_one_open_per_student')) {
        throw new ConflictException('That pupil is already on a route: end that assignment first.');
      }
      if (isOverCapacity(error)) throw new ConflictException('The route’s vehicle is full.');
      throw error;
    }
  }

  async endAssignment(tenantId: string, userId: string, assignmentId: string): Promise<AssignmentView> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM transport_assignment WHERE id = $1',
        [assignmentId],
      );
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such assignment at this school.');
    await this.mayWriteAt(tenantId, userId, found.branch_id);
    const label = actorLabel();
    const today = this.today();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ ends_on: string | null }>(
        `SELECT to_char(ends_on, 'YYYY-MM-DD') AS ends_on FROM transport_assignment WHERE id = $1 FOR UPDATE`,
        [assignmentId],
      );
      if (rows[0]?.ends_on) throw new ConflictException(`This assignment already ended on ${rows[0].ends_on}.`);
      await client.query(
        'UPDATE transport_assignment SET ends_on = greatest(starts_on, $2::date), ended_by_label = $3 WHERE id = $1',
        [assignmentId, today, label],
      );
      const view = await this.assignmentById(client, assignmentId);
      audit({
        action: 'transport.pupil_unassigned',
        entityType: 'transport_assignment',
        entityId: view.id,
        branchId: view.branchId,
        summary: `${view.studentName} was taken off route ${view.routeCode}`,
        before: { endsOn: null },
        after: { endsOn: view.endsOn },
      });
      return view;
    });
  }

  // ------------------------------------------------------------- manifest

  async manifest(tenantId: string, userId: string, routeId: string): Promise<Manifest> {
    const route = await this.mayActOnRoute(tenantId, userId, routeId, 'R');
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const [view] = await this.routeViews(client, [routeId]);
      const { rows: pupils } = await client.query<{
        stop_id: string;
        student_id: string;
        full_name: string;
        label: string | null;
        not_riding: NotRidingToday;
      }>(
        `SELECT a.stop_id, a.student_id, s.full_name,
                nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '') AS label,
                transport_not_riding_on(a.student_id, $2::date) AS not_riding
           FROM transport_rides_on($2::date) a
           JOIN student s ON s.id = a.student_id
           LEFT JOIN section sec ON sec.tenant_id = s.tenant_id AND sec.id = s.section_id
           LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
          WHERE a.route_id = $1
          ORDER BY lower(s.full_name), s.id`,
        [routeId, today],
      );
      const { rows: events } = await client.query<BoardingRow>(
        `${BOARDING_SELECT} WHERE b.route_id = $1 AND b.service_date = $2::date ORDER BY b.occurred_at, b.id`,
        [routeId, today],
      );
      const last = new Map<string, BoardingKind>();
      for (const e of events) last.set(e.student_id, e.kind);
      const stops: ManifestStop[] = (view?.stops ?? []).map((stop) => ({
        ...stop,
        pupils: pupils
          .filter((p) => p.stop_id === stop.id)
          .map((p) => ({
            studentId: p.student_id,
            name: p.full_name,
            label: p.label,
            lastToday: last.get(p.student_id) ?? 'none',
            notRiding: p.not_riding,
          })),
      }));
      return {
        routeId,
        code: route.code,
        name: route.name,
        serviceDate: today,
        vehicle: view?.vehicle ?? null,
        stops,
        events: events.map(boardingView),
      };
    });
  }

  // ------------------------------------------------------------ boardings

  async recordBoarding(tenantId: string, userId: string, body: RecordBoarding): Promise<RecordedBoarding> {
    const key = body.idempotencyKey.trim();
    if (!key) throw new BadRequestException('A boarding needs an idempotency key.');
    if ((body.lat === undefined) !== (body.lng === undefined)) {
      throw new BadRequestException('Send both lat and lng, or neither.');
    }
    const route = await this.mayActOnRoute(tenantId, userId, body.routeId, 'W');

    const replay = await this.replayOf(tenantId, key, body);
    if (replay) return replay;
    if (route.status !== 'active') throw new ConflictException('That route is retired.');

    const label = actorLabel();
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: stops } = await client.query<{ id: string }>(
          'SELECT id FROM transport_stop WHERE id = $1 AND route_id = $2',
          [body.stopId, body.routeId],
        );
        if (!stops[0]) throw new NotFoundException('No such stop on this route.');
        // A pupil boards the route they ride on that day. Marked not riding is no bar:
        // a child who turned up is on the bus, and the crew's tap says so.
        const { rows: riding } = await client.query<{ full_name: string }>(
          `SELECT s.full_name FROM transport_rides_on(($3::timestamptz AT TIME ZONE 'Asia/Kolkata')::date) a
             JOIN student s ON s.id = a.student_id
            WHERE a.student_id = $1 AND a.route_id = $2`,
          [body.studentId, body.routeId, body.occurredAt],
        );
        if (!riding[0]) throw new ConflictException('That pupil is not assigned to this route.');

        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                           service_date, idempotency_key, device_lat, device_lng, recorded_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, current_date, $8, $9, $10, $11) RETURNING id`,
          [
            tenantId,
            route.branch_id,
            body.routeId,
            body.stopId,
            body.studentId,
            body.kind,
            body.occurredAt,
            key,
            body.lat ?? null,
            body.lng ?? null,
            label,
          ],
        );
        const view = await this.boardingById(client, (rows[0] as { id: string }).id);
        audit({
          action: body.kind === 'board' ? 'transport.pupil_boarded' : 'transport.pupil_alighted',
          entityType: 'transport_boarding',
          entityId: view.id,
          branchId: route.branch_id,
          summary: `${riding[0].full_name} ${body.kind === 'board' ? 'boarded' : 'alighted'} route ${route.code} at ${view.stopName}`,
          after: { ...view, idempotencyKey: key },
        });
        return { ...view, replayed: false };
      });
    } catch (error) {
      // Two copies of one tap at once: the unique key is the rule, and the
      // loser answers what the winner wrote.
      if (isUniqueViolation(error, 'transport_boarding_idempotency_unique')) {
        const raced = await this.replayOf(tenantId, key, body);
        if (raced) return raced;
      }
      if ((error as { code?: string }).code === '23514') {
        throw new BadRequestException('That boarding is not one the school can record (a time in the future?).');
      }
      throw error;
    }
  }

  /** The event a key already wrote, if any. The same key for a different tap is a conflict. */
  private async replayOf(tenantId: string, key: string, body: RecordBoarding): Promise<RecordedBoarding | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<BoardingRow>(`${BOARDING_SELECT} WHERE b.idempotency_key = $1`, [key]);
      const first = rows[0];
      if (!first) return null;
      if (first.student_id !== body.studentId || first.route_id !== body.routeId || first.kind !== body.kind) {
        throw new ConflictException('That idempotency key was already used for a different boarding.');
      }
      return { ...boardingView(first), replayed: true };
    });
  }

  // ------------------------------------------------------------ one pupil

  /** One pupil's route, stop and today's boardings. The guard has asked whether the pupil is in reach. */
  async pupil(tenantId: string, studentId: string): Promise<PupilTransport> {
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM transport_assignment
          WHERE student_id = $1 AND starts_on <= $2::date AND (ends_on IS NULL OR ends_on >= $2::date)
          ORDER BY starts_on DESC LIMIT 1`,
        [studentId, today],
      );
      const assignment = rows[0] ? await this.assignmentById(client, rows[0].id) : null;
      let stop: StopView | null = null;
      let routeCodeToday: string | null = null;
      if (assignment) {
        const { rows: rides } = await client.query<{ stop_id: string; code: string }>(
          `SELECT x.stop_id, r.code FROM transport_rides_on($2::date) x
             JOIN transport_route r ON r.id = x.route_id
            WHERE x.student_id = $1 LIMIT 1`,
          [studentId, today],
        );
        routeCodeToday = rides[0]?.code ?? assignment.routeCode;
        const { rows: stops } = await client.query<StopRow>(`${STOP_SELECT} WHERE st.id = $1`, [rides[0]?.stop_id ?? assignment.stopId]);
        stop = stops[0] ? stopView(stops[0]) : null;
      }
      const { rows: off } = await client.query<{ session: NotRidingToday }>('SELECT transport_not_riding_on($1, $2::date) AS session', [studentId, today]);
      const { rows: events } = await client.query<BoardingRow>(
        `${BOARDING_SELECT} WHERE b.student_id = $1 AND b.service_date = $2::date ORDER BY b.occurred_at, b.id`,
        [studentId, today],
      );
      return { studentId, assignment, stop, routeCodeToday, notRidingToday: off[0]?.session ?? 'none', today: events.map(boardingView) };
    });
  }

  // -------------------------------------------------------------- helpers

  private routeRefusal(error: unknown): void {
    if (isUniqueViolation(error, 'transport_route_code_unique')) {
      throw new ConflictException('This campus already has a route with that code.');
    }
    if (isOverCapacity(error)) {
      throw new ConflictException('That vehicle has fewer seats than the route has riders.');
    }
    const e = error as { code?: string; constraint?: string } | undefined;
    if (e?.code === '23503' && e.constraint?.startsWith('transport_route_')) {
      throw new BadRequestException(
        'The vehicle, driver or attendant is not at this route’s campus, or is not a driver or attendant.',
      );
    }
  }

  private async routeAt(tenantId: string, routeId: string): Promise<{ branch_id: string; code: string }> {
    const route = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; code: string }>(
        'SELECT branch_id, code FROM transport_route WHERE id = $1',
        [routeId],
      );
      return rows[0];
    });
    if (!route) throw new NotFoundException('No such route at this school.');
    return route;
  }

  private async routeViews(client: PoolClient, ids: readonly string[]): Promise<RouteView[]> {
    if (!ids.length) return [];
    const today = this.today();
    const { rows } = await client.query<{
      id: string;
      branch_id: string;
      code: string;
      name: string;
      status: 'active' | 'retired';
      vehicle_id: string | null;
      driver_id: string | null;
      driver_name: string | null;
      driver_licence: string | null;
      attendant_id: string | null;
      attendant_name: string | null;
      riders: number;
    }>(
      `SELECT r.id, r.branch_id, r.code, r.name, r.status, r.vehicle_id,
              r.driver_id, ds.full_name AS driver_name, to_char(dc.licence_expires_on, 'YYYY-MM-DD') AS driver_licence, r.attendant_id, ats.full_name AS attendant_name,
              (SELECT count(*)::int FROM transport_assignment a
                WHERE a.tenant_id = r.tenant_id AND a.route_id = r.id AND a.ends_on IS NULL) AS riders
         FROM transport_route r
         LEFT JOIN transport_crew dc ON dc.tenant_id = r.tenant_id AND dc.id = r.driver_id
         LEFT JOIN staff ds ON ds.tenant_id = dc.tenant_id AND ds.id = dc.staff_id
         LEFT JOIN transport_crew ac ON ac.tenant_id = r.tenant_id AND ac.id = r.attendant_id
         LEFT JOIN staff ats ON ats.tenant_id = ac.tenant_id AND ats.id = ac.staff_id
        WHERE r.id = ANY ($1::uuid[])
        ORDER BY r.code, r.id`,
      [ids],
    );
    const vehicleIds = rows.map((r) => r.vehicle_id).filter((v): v is string => v !== null);
    const { rows: vehicles } = vehicleIds.length
      ? await client.query<VehicleRow>(`${VEHICLE_SELECT} WHERE v.id = ANY ($1::uuid[])`, [vehicleIds])
      : { rows: [] as VehicleRow[] };
    const { rows: stops } = await client.query<StopRow>(
      `${STOP_SELECT} WHERE st.route_id = ANY ($1::uuid[]) ORDER BY st.seq`,
      [ids],
    );
    return rows.map((r) => {
      const vehicle = vehicles.find((v) => v.id === r.vehicle_id);
      const asRoute: RouteVehicle | null = vehicle
        ? {
            id: vehicle.id,
            registrationNo: vehicle.registration_no,
            capacity: vehicle.capacity,
            flags: vehicleView(vehicle, today).flags,
          }
        : null;
      return {
        id: r.id,
        branchId: r.branch_id,
        code: r.code,
        name: r.name,
        status: r.status,
        vehicle: asRoute,
        driver: r.driver_id ? { id: r.driver_id, name: r.driver_name as string } : null,
        attendant: r.attendant_id ? { id: r.attendant_id, name: r.attendant_name as string } : null,
        warnings: [
          ...(asRoute?.flags.includes('fitness_expired') ? (['fitness_expired'] as const) : []),
          ...(r.driver_licence && paperState(r.driver_licence, today) === 'expired' ? (['licence_expired'] as const) : []),
        ],
        riders: r.riders,
        stops: stops.filter((s) => s.route_id === r.id).map(stopView),
      };
    });
  }

  private async assignmentById(client: PoolClient, id: string): Promise<AssignmentView> {
    const { rows } = await client.query<{
      id: string;
      branch_id: string;
      student_id: string;
      student_name: string;
      route_id: string;
      route_code: string;
      stop_id: string;
      stop_name: string;
      starts_on: string;
      ends_on: string | null;
    }>(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [id]);
    const r = rows[0];
    if (!r) throw new NotFoundException('No such assignment at this school.');
    return {
      id: r.id,
      branchId: r.branch_id,
      studentId: r.student_id,
      studentName: r.student_name,
      routeId: r.route_id,
      routeCode: r.route_code,
      stopId: r.stop_id,
      stopName: r.stop_name,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
    };
  }

  private async boardingById(client: PoolClient, id: string): Promise<BoardingView> {
    const { rows } = await client.query<BoardingRow>(`${BOARDING_SELECT} WHERE b.id = $1`, [id]);
    return boardingView(rows[0] as BoardingRow);
  }
}

/** ok, due within 30 days, or past. `today` and `expiresOn` are YYYY-MM-DD at the school. */
export function paperState(expiresOn: string, today: string): PaperState {
  if (expiresOn < today) return 'expired';
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + DUE_SOON_DAYS);
  return expiresOn <= soon.toISOString().slice(0, 10) ? 'due_soon' : 'ok';
}

function vehicleView(r: VehicleRow, today: string): VehicleView {
  const papers: PaperCheck[] = (
    [
      ['fitness', r.fitness],
      ['permit', r.permit],
      ['insurance', r.insurance],
    ] as const
  ).map(([paper, expiresOn]) => ({ paper, expiresOn, state: paperState(expiresOn, today) }));
  return {
    id: r.id,
    branchId: r.branch_id,
    registrationNo: r.registration_no,
    kind: r.kind,
    capacity: r.capacity,
    status: r.status,
    papers,
    flags: papers.filter((p) => p.state !== 'ok').map((p) => `${p.paper}_${p.state}`),
  };
}

function stopView(r: StopRow): StopView {
  return {
    id: r.id,
    seq: r.seq,
    name: r.name,
    lat: Number(r.lat),
    lng: Number(r.lng),
    radiusM: r.radius_m,
    pickupAt: r.pickup_at,
    dropAt: r.drop_at,
  };
}

function boardingView(r: BoardingRow): BoardingView {
  return {
    id: r.id,
    routeId: r.route_id,
    stopId: r.stop_id,
    stopName: r.stop_name,
    studentId: r.student_id,
    kind: r.kind,
    occurredAt: new Date(r.occurred_at).toISOString(),
    serviceDate: r.service_date,
    insideGeofence: r.inside_geofence,
  };
}
