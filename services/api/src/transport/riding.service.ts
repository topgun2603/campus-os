import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AskStopChange,
  DeskMarkNotRiding,
  DeskStopChangeView,
  MarkNotRiding,
  NotRidingList,
  NotRidingQuery,
  NotRidingSession,
  NotRidingView,
  RidingRequests,
  RouteOption,
  StopChangeKind,
  StopChangeList,
  StopChangeQuery,
  StopChangeStatus,
  StopChangeView,
} from './riding.dto';
import { TransportService } from './transport.service';

/**
 * Not riding, and stop changes (S4-TRA-07).
 *
 * Not riding takes effect at once and asks nobody: the crew's list says so from that
 * moment. A stop change waits for the desk, because it may take a seat on another
 * bus, and the parent hears what was decided either way.
 */

/** How far ahead a parent may mark or ask. A term, roughly. */
const FURTHEST_DAYS = 120;

interface NotRidingRow {
  id: string;
  student_id: string;
  student_name: string;
  from_date: string;
  to_date: string;
  session: NotRidingSession;
  reason: string | null;
  requested_by_label: string;
  cancelled_at: Date | null;
  route_code: string | null;
}

const NOT_RIDING_SELECT = `
  SELECT n.id, n.student_id, s.full_name AS student_name,
         to_char(n.from_date, 'YYYY-MM-DD') AS from_date, to_char(n.to_date, 'YYYY-MM-DD') AS to_date,
         n.session, n.reason, n.requested_by_label, n.cancelled_at,
         (SELECT r.code FROM transport_rides_on(n.from_date) x
            JOIN transport_route r ON r.id = x.route_id
           WHERE x.student_id = n.student_id LIMIT 1) AS route_code
    FROM transport_not_riding n
    JOIN student s ON s.tenant_id = n.tenant_id AND s.id = n.student_id`;

function notRidingView(r: NotRidingRow): NotRidingView {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    from: r.from_date,
    to: r.to_date,
    session: r.session,
    reason: r.reason,
    requestedBy: r.requested_by_label,
    active: r.cancelled_at === null,
    routeCode: r.route_code,
  };
}

interface StopChangeRow {
  id: string;
  branch_id: string;
  student_id: string;
  student_name: string;
  from_route_code: string;
  from_stop_name: string;
  from_route_id: string;
  to_route_id: string;
  to_route_code: string;
  to_stop_id: string;
  to_stop_name: string;
  kind: StopChangeKind;
  effective_from: string;
  weekdays: number[] | null;
  reason: string | null;
  status: StopChangeStatus;
  decision_reason: string | null;
  requested_by_label: string;
  created_at: Date;
  seats_left: number | null;
}

const STOP_CHANGE_SELECT = `
  SELECT c.id, c.branch_id, c.student_id, s.full_name AS student_name,
         fr.code AS from_route_code, fs.name AS from_stop_name, c.from_route_id,
         c.to_route_id, tr.code AS to_route_code, c.to_stop_id, ts.name AS to_stop_name,
         c.kind, to_char(c.effective_from, 'YYYY-MM-DD') AS effective_from, c.weekdays, c.reason, c.status,
         c.decision_reason, c.requested_by_label, c.created_at,
         (SELECT v.capacity
                 - (SELECT count(*) FROM transport_assignment a
                     WHERE a.tenant_id = c.tenant_id AND a.route_id = c.to_route_id AND a.ends_on IS NULL)::int
                 - (SELECT count(*) FROM transport_stop_change o
                     WHERE o.tenant_id = c.tenant_id AND o.to_route_id = c.to_route_id AND o.from_route_id <> c.to_route_id
                       AND o.status = 'approved' AND o.kind = 'recurring')::int
            FROM transport_vehicle v
           WHERE v.tenant_id = tr.tenant_id AND v.id = tr.vehicle_id) AS seats_left
    FROM transport_stop_change c
    JOIN student s ON s.tenant_id = c.tenant_id AND s.id = c.student_id
    JOIN transport_route fr ON fr.tenant_id = c.tenant_id AND fr.id = c.from_route_id
    JOIN transport_stop fs ON fs.tenant_id = c.tenant_id AND fs.id = c.from_stop_id
    JOIN transport_route tr ON tr.tenant_id = c.tenant_id AND tr.id = c.to_route_id
    JOIN transport_stop ts ON ts.tenant_id = c.tenant_id AND ts.id = c.to_stop_id`;

function stopChangeView(r: StopChangeRow): StopChangeView {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    fromRouteCode: r.from_route_code,
    fromStopName: r.from_stop_name,
    toRouteId: r.to_route_id,
    toRouteCode: r.to_route_code,
    toStopId: r.to_stop_id,
    toStopName: r.to_stop_name,
    kind: r.kind,
    effectiveFrom: r.effective_from,
    weekdays: r.weekdays,
    reason: r.reason,
    status: r.status,
    decisionReason: r.decision_reason,
    requestedBy: r.requested_by_label,
    requestedAt: r.created_at.toISOString(),
  };
}

const deskView = (r: StopChangeRow): DeskStopChangeView => ({ ...stopChangeView(r), seatsLeft: r.seats_left });

const label = (): string => currentContext()?.actorLabel ?? 'The school';
const uniqueOn = (error: unknown, name: string): boolean =>
  (error as { code?: string; constraint?: string }).code === '23505' && (error as { constraint?: string }).constraint === name;
const overCapacity = (error: unknown): boolean => (error as { constraint?: string }).constraint === 'transport_vehicle_capacity';

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

@Injectable()
export class RidingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly transport: TransportService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------- a parent

  /** The guard has asked whether the child is in reach. */
  async requests(tenantId: string, studentId: string): Promise<RidingRequests> {
    const today = this.transport.today();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: notRiding } = await client.query<NotRidingRow>(
        `${NOT_RIDING_SELECT} WHERE n.student_id = $1 AND n.cancelled_at IS NULL AND n.to_date >= $2::date ORDER BY n.from_date, n.id`,
        [studentId, today],
      );
      const { rows: changes } = await client.query<StopChangeRow>(
        `${STOP_CHANGE_SELECT} WHERE c.student_id = $1 ORDER BY c.created_at DESC, c.id DESC LIMIT 20`,
        [studentId],
      );
      return { notRiding: notRiding.map(notRidingView), stopChanges: changes.map(stopChangeView), routes: await this.routesFor(client, studentId) };
    });
  }

  /** No seats and no other child: a route's stops are all a parent needs to choose. */
  private async routesFor(client: PoolClient, studentId: string): Promise<RouteOption[]> {
    const { rows } = await client.query<{ route_id: string; code: string; route_name: string; stop_id: string; stop_name: string; pickup_at: string | null; drop_at: string | null }>(
      `SELECT r.id AS route_id, r.code, r.name AS route_name, st.id AS stop_id, st.name AS stop_name,
              to_char(st.pickup_at, 'HH24:MI') AS pickup_at, to_char(st.drop_at, 'HH24:MI') AS drop_at
         FROM student s
         JOIN transport_route r ON r.tenant_id = s.tenant_id AND r.branch_id = s.branch_id AND r.status = 'active'
         JOIN transport_stop st ON st.tenant_id = r.tenant_id AND st.route_id = r.id
        WHERE s.id = $1
        ORDER BY r.code, st.seq`,
      [studentId],
    );
    const routes = new Map<string, RouteOption>();
    for (const row of rows) {
      const route = routes.get(row.route_id) ?? { id: row.route_id, code: row.code, name: row.route_name, stops: [] };
      route.stops.push({ id: row.stop_id, name: row.stop_name, pickupAt: row.pickup_at, dropAt: row.drop_at });
      routes.set(row.route_id, route);
    }
    return [...routes.values()];
  }

  /** At once, with no approval. The same key is the same mark, however many times it is sent. */
  async markNotRiding(tenantId: string, userId: string, studentId: string, body: MarkNotRiding): Promise<NotRidingView> {
    const key = body.idempotencyKey.trim();
    if (!key) throw new BadRequestException('This needs an idempotency key.');
    const replay = await this.notRidingByKey(tenantId, studentId, key);
    if (replay) return replay;

    const today = this.transport.today();
    if (body.from < today) throw new BadRequestException('That date has passed.');
    if (body.to < body.from) throw new BadRequestException('The last day is before the first.');
    if (body.to > addDays(today, FURTHEST_DAYS)) throw new BadRequestException(`That is more than ${FURTHEST_DAYS} days away.`);
    const reason = body.reason?.trim() || null;

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: riding } = await client.query<{ branch_id: string }>(
          `SELECT branch_id FROM transport_assignment
            WHERE student_id = $1 AND (ends_on IS NULL OR ends_on >= $2::date) AND starts_on <= $3::date
            ORDER BY starts_on DESC LIMIT 1`,
          [studentId, body.from, body.to],
        );
        const branchId = riding[0]?.branch_id;
        if (!branchId) throw new ConflictException('This child is not on a bus on those days.');
        const { rows: clash } = await client.query(
          `SELECT 1 FROM transport_not_riding
            WHERE student_id = $1 AND cancelled_at IS NULL AND from_date <= $3::date AND to_date >= $2::date
              AND (session = 'both' OR $4 = 'both' OR session = $4) LIMIT 1`,
          [studentId, body.from, body.to, body.session],
        );
        if (clash[0]) throw new ConflictException('Some of those days are already marked.');
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_not_riding (tenant_id, branch_id, student_id, from_date, to_date, session, reason, request_key, requested_by, requested_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [branchId, studentId, body.from, body.to, body.session, reason, key, userId, label()],
        );
        const id = (rows[0] as { id: string }).id;
        const view = await this.oneNotRiding(client, id);
        audit({
          action: 'transport.not_riding_marked',
          entityType: 'transport_not_riding',
          entityId: id,
          branchId,
          summary: `${view.studentName} will not ride, ${view.session}, ${view.from} to ${view.to}`,
          after: { studentId, from: view.from, to: view.to, session: view.session, reason, idempotencyKey: key },
        });
        return view;
      });
    } catch (error) {
      if (uniqueOn(error, 'transport_not_riding_key_once')) {
        const raced = await this.notRidingByKey(tenantId, studentId, key);
        if (raced) return raced;
      }
      throw error;
    }
  }

  private async notRidingByKey(tenantId: string, studentId: string, key: string): Promise<NotRidingView | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<NotRidingRow>(`${NOT_RIDING_SELECT} WHERE n.request_key = $1`, [key]);
      const first = rows[0];
      if (!first) return null;
      if (first.student_id !== studentId) throw new ConflictException('That idempotency key was already used for another child.');
      return notRidingView(first);
    });
  }

  private async oneNotRiding(client: PoolClient, id: string): Promise<NotRidingView> {
    const { rows } = await client.query<NotRidingRow>(`${NOT_RIDING_SELECT} WHERE n.id = $1`, [id]);
    return notRidingView(rows[0] as NotRidingRow);
  }

  /** The child is riding after all. Calling it off twice is calling it off once. */
  async cancelNotRiding(studentId: string, id: string): Promise<NotRidingView> {
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ branch_id: string; cancelled_at: Date | null; to_date: string }>(
        `SELECT branch_id, cancelled_at, to_char(to_date, 'YYYY-MM-DD') AS to_date
           FROM transport_not_riding WHERE id = $1 AND student_id = $2 FOR UPDATE`,
        [id, studentId],
      );
      const found = rows[0];
      if (!found) throw new NotFoundException('No such mark for this child.');
      if (found.cancelled_at) return this.oneNotRiding(client, id);
      if (found.to_date < this.transport.today()) throw new ConflictException('Those days have passed.');
      await client.query('UPDATE transport_not_riding SET cancelled_at = now(), cancelled_by_label = $2 WHERE id = $1', [id, label()]);
      const view = await this.oneNotRiding(client, id);
      audit({
        action: 'transport.not_riding_cancelled',
        entityType: 'transport_not_riding',
        entityId: id,
        branchId: found.branch_id,
        summary: `${view.studentName} is riding after all, ${view.from} to ${view.to}`,
        before: { active: true },
        after: { active: false },
      });
      return view;
    });
  }

  /** A parent asks. The same key is the same question. */
  async askStopChange(tenantId: string, userId: string, studentId: string, body: AskStopChange): Promise<StopChangeView> {
    const key = body.idempotencyKey.trim();
    if (!key) throw new BadRequestException('This needs an idempotency key.');
    const replay = await this.stopChangeByKey(tenantId, studentId, key);
    if (replay) return stopChangeView(replay);

    const today = this.transport.today();
    if (body.effectiveFrom < today) throw new BadRequestException('That date has passed.');
    if (body.effectiveFrom > addDays(today, FURTHEST_DAYS)) throw new BadRequestException(`That is more than ${FURTHEST_DAYS} days away.`);
    const weekdays = body.kind === 'recurring' ? [...(body.weekdays ?? [])].sort((a, b) => a - b) : null;
    if (body.kind === 'recurring' && !weekdays?.length) throw new BadRequestException('Say which days of the week.');
    if (body.kind === 'from_date' && body.weekdays?.length) throw new BadRequestException('Days of the week are for a recurring change.');
    const reason = body.reason?.trim() || null;

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: homes } = await client.query<{ branch_id: string; route_id: string; stop_id: string }>(
          'SELECT branch_id, route_id, stop_id FROM transport_assignment WHERE student_id = $1 AND ends_on IS NULL',
          [studentId],
        );
        const home = homes[0];
        if (!home) throw new ConflictException('This child is not on a bus yet: the school assigns the first stop.');
        const { rows: stops } = await client.query<{ route_id: string }>(
          `SELECT st.route_id FROM transport_stop st
             JOIN transport_route r ON r.tenant_id = st.tenant_id AND r.id = st.route_id
            WHERE st.id = $1 AND r.branch_id = $2 AND r.status = 'active'`,
          [body.toStopId, home.branch_id],
        );
        const target = stops[0];
        if (!target) throw new NotFoundException('No such stop on a route at this child’s campus.');
        if (body.toStopId === home.stop_id) throw new BadRequestException('This child already rides from that stop.');
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_stop_change
             (tenant_id, branch_id, student_id, from_route_id, from_stop_id, to_route_id, to_stop_id, kind, effective_from, weekdays, reason, request_key, requested_by, requested_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9::smallint[], $10, $11, $12, $13) RETURNING id`,
          [home.branch_id, studentId, home.route_id, home.stop_id, target.route_id, body.toStopId, body.kind, body.effectiveFrom, weekdays, reason, key, userId, label()],
        );
        const id = (rows[0] as { id: string }).id;
        const row = await this.oneStopChange(client, id);
        audit({
          action: 'transport.stop_change_asked',
          entityType: 'transport_stop_change',
          entityId: id,
          branchId: home.branch_id,
          summary: `${row.student_name}: asked to move to ${row.to_stop_name} on route ${row.to_route_code}`,
          after: { studentId, toStopId: body.toStopId, kind: body.kind, effectiveFrom: body.effectiveFrom, weekdays, reason, idempotencyKey: key },
        });
        return stopChangeView(row);
      });
    } catch (error) {
      if (uniqueOn(error, 'transport_stop_change_key_once')) {
        const raced = await this.stopChangeByKey(tenantId, studentId, key);
        if (raced) return stopChangeView(raced);
      }
      if (uniqueOn(error, 'transport_stop_change_one_pending')) {
        throw new ConflictException('A stop change for this child is already waiting for the transport desk.');
      }
      throw error;
    }
  }

  private async stopChangeByKey(tenantId: string, studentId: string, key: string): Promise<StopChangeRow | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<StopChangeRow>(`${STOP_CHANGE_SELECT} WHERE c.request_key = $1`, [key]);
      const first = rows[0];
      if (!first) return null;
      if (first.student_id !== studentId) throw new ConflictException('That idempotency key was already used for another child.');
      return first;
    });
  }

  private async oneStopChange(client: PoolClient, id: string): Promise<StopChangeRow> {
    const { rows } = await client.query<StopChangeRow>(`${STOP_CHANGE_SELECT} WHERE c.id = $1`, [id]);
    const row = rows[0];
    if (!row) throw new NotFoundException('No such stop change at this school.');
    return row;
  }

  /** A parent takes back a question, or stops a weekly stop. */
  async withdrawStopChange(studentId: string, id: string): Promise<StopChangeView> {
    return stopChangeView(await this.closeRow(id, studentId, false));
  }

  /** The desk stops a weekly stop. */
  async endStopChange(tenantId: string, userId: string, id: string): Promise<DeskStopChangeView> {
    await this.deskMayAct(tenantId, userId, id);
    return deskView(await this.closeRow(id, null, true));
  }

  private closeRow(id: string, studentId: string | null, desk: boolean): Promise<StopChangeRow> {
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: StopChangeStatus; kind: StopChangeKind; branch_id: string; student_id: string }>(
        'SELECT status, kind, branch_id, student_id FROM transport_stop_change WHERE id = $1 FOR UPDATE',
        [id],
      );
      const found = rows[0];
      if (!found || (studentId !== null && found.student_id !== studentId)) throw new NotFoundException('No such stop change for this child.');
      const next: StopChangeStatus | null =
        found.status === 'pending' && !desk ? 'withdrawn' : found.status === 'approved' && found.kind === 'recurring' ? 'ended' : null;
      if (!next) throw new ConflictException('That change is not open any more.');
      await client.query('UPDATE transport_stop_change SET status = $2 WHERE id = $1', [id, next]);
      const row = await this.oneStopChange(client, id);
      audit({
        action: next === 'withdrawn' ? 'transport.stop_change_withdrawn' : 'transport.stop_change_ended',
        entityType: 'transport_stop_change',
        entityId: id,
        branchId: found.branch_id,
        summary: `${row.student_name}: ${next === 'withdrawn' ? 'the request to move' : 'the weekly stop at'} ${row.to_stop_name} ${next === 'withdrawn' ? 'was taken back' : 'has ended'}`,
        before: { status: found.status },
        after: { status: next },
      });
      return row;
    });
  }

  // ------------------------------------------------------------- the desk

  /**
   * A parent phoned (S4-TRA-11). The same mark as the parent's own, by the same rules,
   * and the trail says who at the desk took the call. The parent sees it in the app
   * and can call it off.
   */
  async deskMark(tenantId: string, userId: string, body: DeskMarkNotRiding): Promise<NotRidingView> {
    const reach = await this.transport.campuses(tenantId, userId);
    const branch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM student WHERE id = $1', [body.studentId]);
      return rows[0]?.branch_id;
    });
    if (!branch || !(reach.everyone || reach.branchIds.includes(branch))) throw new NotFoundException('No such pupil at a campus you reach.');
    return this.markNotRiding(tenantId, userId, body.studentId, body);
  }

  async deskCancel(tenantId: string, userId: string, id: string): Promise<NotRidingView> {
    const reach = await this.transport.campuses(tenantId, userId);
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ student_id: string; branch_id: string }>('SELECT student_id, branch_id FROM transport_not_riding WHERE id = $1', [id]);
      return rows[0];
    });
    if (!found || !(reach.everyone || reach.branchIds.includes(found.branch_id))) throw new NotFoundException('No such mark at a campus you reach.');
    return this.cancelNotRiding(found.student_id, id);
  }

  async notRiding(tenantId: string, userId: string, query: NotRidingQuery): Promise<NotRidingList> {
    const reach = await this.transport.campuses(tenantId, userId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<NotRidingRow & { total: string }>(
        `SELECT q.*, count(*) OVER () AS total FROM (${NOT_RIDING_SELECT}
          WHERE ($1::date IS NULL OR n.to_date >= $1::date) AND ($2::date IS NULL OR n.from_date <= $2::date)
            AND ($3::uuid[] IS NULL OR n.branch_id = ANY ($3::uuid[]))) q
         ORDER BY q.from_date DESC, q.id DESC LIMIT $4 OFFSET $5`,
        [query.from ?? null, query.to ?? null, reach.everyone ? null : reach.branchIds, pageSize, (page - 1) * pageSize],
      );
      return { items: rows.map(notRidingView), total: rows[0] ? Number(rows[0].total) : 0, page, pageSize };
    });
  }

  async stopChanges(tenantId: string, userId: string, query: StopChangeQuery): Promise<StopChangeList> {
    const reach = await this.transport.campuses(tenantId, userId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const campuses = reach.everyone ? null : reach.branchIds;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<StopChangeRow & { total: string }>(
        `SELECT q.*, count(*) OVER () AS total FROM (${STOP_CHANGE_SELECT}
          WHERE ($1::text IS NULL OR c.status = $1)
            AND ($2::date IS NULL OR (c.created_at AT TIME ZONE 'Asia/Kolkata')::date >= $2::date)
            AND ($3::date IS NULL OR (c.created_at AT TIME ZONE 'Asia/Kolkata')::date <= $3::date)
            AND ($4::uuid[] IS NULL OR c.branch_id = ANY ($4::uuid[]))) q
         ORDER BY q.created_at DESC, q.id DESC LIMIT $5 OFFSET $6`,
        [query.status ?? null, query.from ?? null, query.to ?? null, campuses, pageSize, (page - 1) * pageSize],
      );
      const { rows: waiting } = await client.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM transport_stop_change WHERE status = 'pending' AND ($1::uuid[] IS NULL OR branch_id = ANY ($1::uuid[]))",
        [campuses],
      );
      return { items: rows.map(deskView), total: rows[0] ? Number(rows[0].total) : 0, page, pageSize, pending: waiting[0]?.n ?? 0 };
    });
  }

  private async deskMayAct(tenantId: string, userId: string, id: string): Promise<void> {
    const reach = await this.transport.campuses(tenantId, userId);
    const branch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM transport_stop_change WHERE id = $1', [id]);
      return rows[0]?.branch_id;
    });
    // Another campus's request and one that does not exist answer alike.
    if (!branch || !(reach.everyone || reach.branchIds.includes(branch))) throw new NotFoundException('No such stop change at this school.');
  }

  /**
   * Yes. A dated change ends the assignment the day before and starts the new one, so
   * the seat rule runs as for any assignment. A day that has already gone becomes today.
   * A weekly one leaves the assignment alone: `transport_rides_on` reads it.
   */
  async approve(tenantId: string, userId: string, id: string, note?: string): Promise<DeskStopChangeView> {
    await this.deskMayAct(tenantId, userId, id);
    const today = this.transport.today();
    const by = label();
    try {
      const row = await this.db.mutate(async (client, audit) => {
        const change = await this.pendingForDecision(client, id);
        const { rows: homes } = await client.query<{ id: string; starts_on: string }>(
          `SELECT id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on FROM transport_assignment
            WHERE student_id = $1 AND ends_on IS NULL FOR UPDATE`,
          [change.student_id],
        );
        const home = homes[0];
        if (!home) throw new ConflictException('This child is no longer on a bus.');
        const movesOn = change.effective_from > today ? change.effective_from : today;

        if (change.kind === 'from_date') {
          // Starting today on an assignment that also started today leaves no day to end on.
          if (movesOn <= home.starts_on) throw new ConflictException(`The child’s current stop only starts on ${home.starts_on}. Choose a later day.`);
          await client.query('UPDATE transport_assignment SET ends_on = $2::date - 1, ended_by_label = $3 WHERE id = $1', [home.id, movesOn, by]);
          await client.query(
            `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)`,
            [change.branch_id, change.student_id, change.to_route_id, change.to_stop_id, movesOn, by],
          );
        } else if (change.to_route_id !== change.from_route_id && change.seats_left !== null && change.seats_left <= 0) {
          throw new ConflictException('The route’s vehicle is full.');
        }

        await client.query(
          `UPDATE transport_stop_change SET status = 'approved', decision_reason = $2, decided_at = now(), decided_by_label = $3, effective_from = $4
            WHERE id = $1`,
          [id, note?.trim() || null, by, movesOn],
        );
        const decided = await this.oneStopChange(client, id);
        audit({
          action: 'transport.stop_change_approved',
          entityType: 'transport_stop_change',
          entityId: id,
          branchId: change.branch_id,
          summary: `${decided.student_name}: moved to ${decided.to_stop_name} on route ${decided.to_route_code} from ${movesOn}`,
          before: { status: 'pending', effectiveFrom: change.effective_from },
          after: { status: 'approved', effectiveFrom: movesOn, seatsLeftWhenDecided: change.seats_left },
        });
        return decided;
      });
      void this.notifications.stopChangeDecided(tenantId, { id, studentId: row.student_id, status: 'approved' });
      return deskView(row);
    } catch (error) {
      if (overCapacity(error)) throw new ConflictException('The route’s vehicle is full.');
      if (uniqueOn(error, 'transport_stop_change_one_recurring')) {
        throw new ConflictException('This child already has a weekly stop: end that first.');
      }
      throw error;
    }
  }

  /** No, and why: the parent reads it. */
  async reject(tenantId: string, userId: string, id: string, reason: string): Promise<DeskStopChangeView> {
    const said = reason.trim();
    if (!said) throw new BadRequestException('Say why, so the parent knows.');
    await this.deskMayAct(tenantId, userId, id);
    const row = await this.db.mutate(async (client, audit) => {
      const change = await this.pendingForDecision(client, id);
      await client.query(
        "UPDATE transport_stop_change SET status = 'rejected', decision_reason = $2, decided_at = now(), decided_by_label = $3 WHERE id = $1",
        [id, said, label()],
      );
      const decided = await this.oneStopChange(client, id);
      audit({
        action: 'transport.stop_change_rejected',
        entityType: 'transport_stop_change',
        entityId: id,
        branchId: change.branch_id,
        summary: `${decided.student_name}: the move to ${decided.to_stop_name} was declined`,
        before: { status: 'pending' },
        after: { status: 'rejected', reason: said },
      });
      return decided;
    });
    void this.notifications.stopChangeDecided(tenantId, { id, studentId: row.student_id, status: 'rejected' });
    return deskView(row);
  }

  private async pendingForDecision(client: PoolClient, id: string): Promise<StopChangeRow> {
    await client.query('SELECT 1 FROM transport_stop_change WHERE id = $1 FOR UPDATE', [id]);
    const row = await this.oneStopChange(client, id);
    if (row.status !== 'pending') throw new ConflictException('That change has already been decided.');
    return row;
  }
}
