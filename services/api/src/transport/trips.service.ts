import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Observable } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { actorLabel, isUniqueViolation } from '../facilities/facilities.shared';
import { LiveHub, type LiveFix, type LiveSignal } from './live.hub';
import { NOT_ON_ROUTE, TransportService } from './transport.service';
import type {
  EndTrip,
  FixesReceived,
  LivePosition,
  LiveRoute,
  PostFixes,
  StartTrip,
  StartedTrip,
  TripDirection,
  TripView,
} from './transport.dto';

/** No fix for this long and the live view says the bus may be out of signal. */
const STALE_MS = 2 * 60_000;
/** A stream closes after this long; the client reconnects, and is asked again who it is. */
const STREAM_MS = Number(process.env['TRANSPORT_STREAM_MS'] ?? 30 * 60_000);
/** A comment line this often keeps proxies from closing a quiet stream. */
const HEARTBEAT_MS = 25_000;
/** A fix may sit this far outside its trip, for a phone clock that drifts. 0208 agrees. */
const GRACE_MS = 60_000;

interface TripRow {
  id: string;
  route_id: string;
  route_code: string;
  branch_id: string;
  direction: TripDirection;
  service_date: string;
  started_at: Date;
  ended_at: Date | null;
  start_key: string;
}

const TRIP_SELECT = `
  SELECT t.id, t.route_id, r.code AS route_code, t.branch_id, t.direction,
         to_char(t.service_date, 'YYYY-MM-DD') AS service_date, t.started_at, t.ended_at, t.start_key
    FROM transport_trip t
    JOIN transport_route r ON r.tenant_id = t.tenant_id AND r.id = t.route_id`;

/**
 * Trips and live positions (S4-TRA-02, ADR-0028).
 *
 * The crew's phone is the tracker (ADR-0026). It starts a trip, posts fixes
 * every few seconds while the trip runs - queued and replayed when it has no
 * signal - and ends it. Who may do each is the same as for boardings: the
 * route's own crew through a grant scoped own_route, or a grant that reaches
 * the route's campus whole. Reading where the bus is follows the manifest's
 * reach, and a guardian reaches it through their own child.
 *
 * **Location is shared only while a trip runs.** A fix outside its trip is
 * dropped and counted, and 0208 refuses one that gets past this. With no trip
 * running, the live view has no position at all - not the last one.
 *
 * **Start and End are audited; fixes are not** (ADR-0028). Each fix row keeps
 * whose session sent it and when we heard it, and the End event counts them.
 *
 * **Replays are safe.** A Start carries the device's key; an End of an ended
 * trip answers the trip; a fix already held at that moment is a duplicate.
 */
@Injectable()
export class TripsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly transport: TransportService,
    private readonly hub: LiveHub,
  ) {}

  // ----------------------------------------------------------------- start

  async start(tenantId: string, userId: string, body: StartTrip): Promise<StartedTrip> {
    const key = body.idempotencyKey.trim();
    if (!key) throw new BadRequestException('A trip needs an idempotency key.');
    const route = await this.transport.mayActOnRoute(tenantId, userId, body.routeId, 'W');

    const replay = await this.replayOf(tenantId, key, body);
    if (replay) return replay;
    if (route.status !== 'active') throw new ConflictException('That route is retired.');

    const label = actorLabel();
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_trip (tenant_id, branch_id, route_id, direction, started_at, service_date,
                                       start_key, started_by_label)
           VALUES ($1, $2, $3, $4, $5, current_date, $6, $7) RETURNING id`,
          [tenantId, route.branch_id, body.routeId, body.direction, body.startedAt, key, label],
        );
        const trip = await this.tripById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'transport.trip_started',
          entityType: 'transport_trip',
          entityId: trip.id,
          branchId: route.branch_id,
          summary: `Route ${route.code} started ${body.direction === 'to_school' ? 'to school' : 'home'}`,
          after: { ...view(trip), idempotencyKey: key },
        });
        return { ...view(trip), replayed: false };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'transport_trip_start_key_unique')) {
        const raced = await this.replayOf(tenantId, key, body);
        if (raced) return raced;
      }
      if (isUniqueViolation(error, 'transport_trip_one_running_per_route')) {
        throw new ConflictException('A trip is already running on this route. End it first.');
      }
      if ((error as { code?: string }).code === '23514') {
        throw new BadRequestException('That start is not one the school can record (a time in the future?).');
      }
      throw error;
    }
  }

  /** The trip a Start key already began, if any. The same key for another route or direction is a conflict. */
  private async replayOf(tenantId: string, key: string, body: StartTrip): Promise<StartedTrip | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TripRow>(`${TRIP_SELECT} WHERE t.start_key = $1`, [key]);
      const first = rows[0];
      if (!first) return null;
      if (first.route_id !== body.routeId || first.direction !== body.direction) {
        throw new ConflictException('That idempotency key already started a different trip.');
      }
      return { ...view(first), replayed: true };
    });
  }

  // ------------------------------------------------------------------- end

  async end(tenantId: string, userId: string, tripId: string, body: EndTrip): Promise<StartedTrip> {
    const found = await this.tripFor(tenantId, userId, tripId);
    if (found.ended_at) return { ...view(found), replayed: true };
    if (new Date(body.endedAt).getTime() < found.started_at.getTime()) {
      throw new BadRequestException('A trip cannot end before it started.');
    }

    const label = actorLabel();
    const ended = await this.db.mutate(async (client, audit) => {
      // Locked, so an End racing another End ends it once.
      const { rows } = await client.query<{ ended_at: Date | null }>(
        'SELECT ended_at FROM transport_trip WHERE id = $1 FOR UPDATE',
        [tripId],
      );
      if (rows[0]?.ended_at) return null;
      await client.query('UPDATE transport_trip SET ended_at = $2, ended_by_label = $3 WHERE id = $1', [
        tripId,
        body.endedAt,
        label,
      ]);
      const { rows: counted } = await client.query<{ fixes: string }>(
        'SELECT count(*) AS fixes FROM transport_position WHERE trip_id = $1',
        [tripId],
      );
      const trip = await this.tripById(client, tripId);
      const fixes = Number(counted[0]?.fixes ?? 0);
      audit({
        action: 'transport.trip_ended',
        entityType: 'transport_trip',
        entityId: tripId,
        branchId: trip.branch_id,
        summary: `Route ${trip.route_code} ended, ${fixes} position${fixes === 1 ? '' : 's'} shared`,
        before: view(found),
        after: { ...view(trip), positions: fixes },
      });
      return trip;
    });
    if (!ended) return { ...view(await this.tripFor(tenantId, userId, tripId)), replayed: true };
    await this.hub.ended(tenantId, ended.route_id, tripId);
    return { ...view(ended), replayed: false };
  }

  // ----------------------------------------------------------------- fixes

  /**
   * A queue of fixes from the crew's phone. Written through withTenant, not
   * mutate: the second write in the API with no audit event (ADR-0028).
   */
  async post(tenantId: string, userId: string, tripId: string, body: PostFixes): Promise<FixesReceived> {
    const trip = await this.tripFor(tenantId, userId, tripId);
    const from = trip.started_at.getTime() - GRACE_MS;
    const to = trip.ended_at ? trip.ended_at.getTime() + GRACE_MS : Number.POSITIVE_INFINITY;

    // One fix per moment: a batch that repeats itself counts as duplicates.
    const byMoment = new Map<number, PostFixes['fixes'][number]>();
    let outside = 0;
    let repeated = 0;
    for (const fix of body.fixes) {
      const at = new Date(fix.recordedAt).getTime();
      if (Number.isNaN(at)) throw new BadRequestException('Every fix needs a time.');
      if (at < from || at > to) {
        outside++;
        continue;
      }
      if (byMoment.has(at)) repeated++;
      else byMoment.set(at, fix);
    }
    const fixes = [...byMoment.values()];
    if (!fixes.length) return { accepted: 0, duplicates: repeated, outside };

    const label = actorLabel();
    let accepted: number;
    try {
      accepted = await this.db.withTenant(tenantId, async (client) => {
        const { rowCount } = await client.query(
          `INSERT INTO transport_position (tenant_id, branch_id, route_id, trip_id, recorded_at, lat, lng,
                                           speed_kmh, heading, accuracy_m, sent_by_label)
           SELECT $1, $2, $3, $4, f.recorded_at, f.lat, f.lng, f.speed_kmh, f.heading, f.accuracy_m, $5
             FROM unnest($6::timestamptz[], $7::numeric[], $8::numeric[], $9::numeric[], $10::int[], $11::int[])
                  AS f (recorded_at, lat, lng, speed_kmh, heading, accuracy_m)
           ON CONFLICT (tenant_id, trip_id, recorded_at) DO NOTHING`,
          [
            tenantId,
            trip.branch_id,
            trip.route_id,
            tripId,
            label,
            fixes.map((f) => f.recordedAt),
            fixes.map((f) => f.lat),
            fixes.map((f) => f.lng),
            fixes.map((f) => f.speedKmh ?? null),
            fixes.map((f) => f.heading ?? null),
            fixes.map((f) => f.accuracyM ?? null),
          ],
        );
        return rowCount ?? 0;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23514') {
        throw new BadRequestException('A fix is not one the school can record (a time in the future?).');
      }
      throw error;
    }

    // Only a running trip moves the bus on the map.
    if (!trip.ended_at) {
      const newest = fixes.reduce((a, b) => (a.recordedAt >= b.recordedAt ? a : b));
      await this.hub.publish(tenantId, {
        routeId: trip.route_id,
        tripId,
        lat: newest.lat,
        lng: newest.lng,
        speedKmh: newest.speedKmh ?? null,
        heading: newest.heading ?? null,
        recordedAt: new Date(newest.recordedAt).toISOString(),
      });
    }
    return { accepted, duplicates: repeated + (fixes.length - accepted), outside };
  }

  // ------------------------------------------------------------------ live

  /** Where a route's bus is now, for a caller who reaches the route. */
  async live(tenantId: string, userId: string, routeId: string): Promise<LiveRoute> {
    await this.transport.mayActOnRoute(tenantId, userId, routeId, 'R');
    return this.liveFor(tenantId, routeId);
  }

  /** Where a pupil's bus is now. The guard has asked whether the pupil is in reach. */
  async pupilLive(tenantId: string, studentId: string): Promise<LiveRoute> {
    const routeId = await this.routeOfPupil(tenantId, studentId);
    if (!routeId) return { routeId: null, trip: null, position: null };
    return this.liveFor(tenantId, routeId);
  }

  /** The live view, then every change, as server-sent events. */
  async stream(tenantId: string, userId: string, routeId: string): Promise<Observable<MessageEvent>> {
    await this.transport.mayActOnRoute(tenantId, userId, routeId, 'R');
    return this.streamFor(tenantId, routeId);
  }

  async pupilStream(tenantId: string, studentId: string): Promise<Observable<MessageEvent>> {
    const routeId = await this.routeOfPupil(tenantId, studentId);
    if (!routeId) {
      return new Observable<MessageEvent>((out) => {
        out.next({ type: 'live', data: { routeId: null, trip: null, position: null } satisfies LiveRoute });
        out.complete();
      });
    }
    return this.streamFor(tenantId, routeId);
  }

  private streamFor(tenantId: string, routeId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((out) => {
      let closed = false;
      // Every event is the whole live view. A fix for the trip already shown
      // moves its position; anything else - a new trip, an ended one - is
      // read afresh, so a signal that lands mid-read is never lost.
      let current: LiveRoute | null = null;
      const emit = (live: LiveRoute): void => {
        current = live;
        out.next({ type: 'live', data: live });
      };
      const send = (): void => {
        this.liveFor(tenantId, routeId).then(
          (live) => {
            if (!closed) emit(live);
          },
          (error: Error) => {
            if (!closed) out.error(error);
          },
        );
      };
      const stop = this.hub.listen(tenantId, routeId, (signal: LiveSignal) => {
        if (closed) return;
        if (signal.kind === 'position' && current?.trip?.id === signal.fix.tripId) {
          emit({ ...current, position: positionOf(signal.fix) });
        } else {
          send();
        }
      });
      send();
      const beat = setInterval(() => out.next({ type: 'ping', data: '' }), HEARTBEAT_MS);
      const limit = setTimeout(() => out.complete(), STREAM_MS);
      beat.unref();
      limit.unref();
      return () => {
        closed = true;
        clearInterval(beat);
        clearTimeout(limit);
        stop();
      };
    });
  }

  private async liveFor(tenantId: string, routeId: string): Promise<LiveRoute> {
    const running = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TripRow>(
        `${TRIP_SELECT} WHERE t.route_id = $1 AND t.ended_at IS NULL`,
        [routeId],
      );
      const trip = rows[0];
      if (!trip) return null;
      const { rows: last } = await client.query<{
        lat: number;
        lng: number;
        speed_kmh: number | null;
        heading: number | null;
        recorded_at: Date;
      }>(
        `SELECT lat::float8 AS lat, lng::float8 AS lng, speed_kmh::float8 AS speed_kmh, heading, recorded_at
           FROM transport_position WHERE trip_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
        [trip.id],
      );
      return { trip, last: last[0] ?? null };
    });
    if (!running) return { routeId, trip: null, position: null };

    // The hub's fix is the fast answer; the newest row is the same answer when Redis has lost it.
    const held = await this.hub.latest(tenantId, routeId);
    const fix: LiveFix | null =
      held && held.tripId === running.trip.id
        ? held
        : running.last
          ? {
              routeId,
              tripId: running.trip.id,
              lat: running.last.lat,
              lng: running.last.lng,
              speedKmh: running.last.speed_kmh,
              heading: running.last.heading,
              recordedAt: running.last.recorded_at.toISOString(),
            }
          : null;
    return { routeId, trip: view(running.trip), position: fix ? positionOf(fix) : null };
  }

  // --------------------------------------------------------------- helpers

  /** A trip, for a caller who may act on its route. Another school's and one out of reach answer alike. */
  private async tripFor(tenantId: string, userId: string, tripId: string): Promise<TripRow> {
    const trip = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TripRow>(`${TRIP_SELECT} WHERE t.id = $1`, [tripId]);
      return rows[0];
    });
    if (!trip) throw new ForbiddenException(NOT_ON_ROUTE);
    await this.transport.mayActOnRoute(tenantId, userId, trip.route_id, 'W');
    return trip;
  }

  private async tripById(client: PoolClient, id: string): Promise<TripRow> {
    const { rows } = await client.query<TripRow>(`${TRIP_SELECT} WHERE t.id = $1`, [id]);
    return rows[0] as TripRow;
  }

  private async routeOfPupil(tenantId: string, studentId: string): Promise<string | null> {
    const today = this.transport.today();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ route_id: string }>(
        `SELECT route_id FROM transport_assignment
          WHERE student_id = $1 AND starts_on <= $2::date AND (ends_on IS NULL OR ends_on >= $2::date)
          ORDER BY starts_on DESC LIMIT 1`,
        [studentId, today],
      );
      return rows[0]?.route_id ?? null;
    });
  }
}

function view(row: TripRow): TripView {
  return {
    id: row.id,
    routeId: row.route_id,
    routeCode: row.route_code,
    direction: row.direction,
    serviceDate: row.service_date,
    startedAt: row.started_at.toISOString(),
    endedAt: row.ended_at ? row.ended_at.toISOString() : null,
  };
}

function positionOf(fix: LiveFix): LivePosition {
  return {
    lat: fix.lat,
    lng: fix.lng,
    speedKmh: fix.speedKmh,
    heading: fix.heading,
    recordedAt: fix.recordedAt,
    stale: Date.now() - new Date(fix.recordedAt).getTime() > STALE_MS,
  };
}
