import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { NotificationsService } from '../notifications/notifications.service';
import { cleanImage, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import type {
  PreTripCheckInput,
  PreTripCheckList,
  PreTripCheckQuery,
  PreTripCheckView,
  PreTripItem,
  PreTripItemsInput,
  PreTripResult,
} from './pre-trip.dto';
import { TransportService } from './transport.service';

/**
 * The pre-trip check (S4-TRA-06). The crew ticks the bus's list before Start
 * trip. A failed item alerts the desk and does not stop the trip: holding a bus
 * is the school's call, made by a person looking at it.
 *
 * What the crew saw is kept on the check. A phone offline since the list changed
 * still sends what it asked, and that is the record of what was asked.
 */

/** From the school-bus safety guidelines. The school edits its own copy. */
export const PRESET: readonly PreTripItem[] = [
  { key: 'tyres_brakes', label: 'Tyres and brakes' },
  { key: 'first_aid', label: 'First-aid box' },
  { key: 'fire_extinguisher', label: 'Fire extinguisher' },
  { key: 'speed_governor', label: 'Speed governor' },
  { key: 'cctv', label: 'CCTV working' },
  { key: 'woman_attendant', label: 'Woman attendant on board' },
];

/** A phone's clock can run fast; a check dated further ahead than this is refused. */
const CLOCK_SKEW_MINUTES = 10;

interface CheckRow {
  id: string;
  route_id: string;
  route_code: string;
  vehicle_label: string | null;
  direction: 'to_school' | 'from_school';
  service_date: string;
  checked_at: Date;
  results: PreTripResult[];
  failed_count: number;
  checked_by_label: string;
  has_photo: boolean;
}

const COLUMNS = `c.id, c.route_id, r.code AS route_code, c.vehicle_label, c.direction,
                 to_char(c.service_date, 'YYYY-MM-DD') AS service_date, c.checked_at, c.results, c.failed_count, c.checked_by_label,
                 EXISTS (SELECT 1 FROM transport_pre_trip_photo ph WHERE ph.check_id = c.id) AS has_photo`;

function view(row: CheckRow): PreTripCheckView {
  return {
    id: row.id,
    routeId: row.route_id,
    routeCode: row.route_code,
    vehicle: row.vehicle_label,
    direction: row.direction,
    serviceDate: row.service_date,
    checkedAt: row.checked_at.toISOString(),
    results: row.results,
    failedCount: row.failed_count,
    checkedBy: row.checked_by_label,
    hasPhoto: row.has_photo,
  };
}

@Injectable()
export class PreTripService {
  private readonly logger = new Logger(PreTripService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly transport: TransportService,
    private readonly notifications: NotificationsService,
    private readonly files: FileStore,
  ) {}

  /** The school's list, or the preset until it has saved one. */
  async items(tenantId: string): Promise<{ items: PreTripItem[]; isPreset: boolean }> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ item_key: string; label: string; active: boolean }>(
        'SELECT item_key, label, active FROM transport_check_item ORDER BY position, item_key',
      );
      if (rows.length === 0) return { items: [...PRESET], isPreset: true };
      return { items: rows.filter((r) => r.active).map((r) => ({ key: r.item_key, label: r.label })), isPreset: false };
    });
  }

  /** Saves the school's list. An item dropped is retired, so checks made against it still read. */
  async setItems(tenantId: string, body: PreTripItemsInput): Promise<{ items: PreTripItem[]; isPreset: boolean }> {
    const seen = new Set<string>();
    const items = body.items.map((item) => {
      const label = item.label.trim();
      if (!label) throw new BadRequestException('Every item on the list needs words.');
      if (seen.has(item.key)) throw new ConflictException('Two items on the list have the same key.');
      seen.add(item.key);
      return { key: item.key, label };
    });
    if (items.length === 0) throw new BadRequestException('The list needs at least one item.');
    await this.db.mutate(async (client, audit) => {
      const { rows: branches } = await client.query<{ id: string }>('SELECT id FROM branch ORDER BY created_at, id LIMIT 1');
      const branchId = branches[0]?.id;
      if (!branchId) throw new ConflictException('This school has no campus to file this under.');
      const before = await client.query<{ item_key: string; label: string; active: boolean }>('SELECT item_key, label, active FROM transport_check_item');
      await client.query('UPDATE transport_check_item SET active = false WHERE NOT (item_key = ANY($1::text[]))', [items.map((i) => i.key)]);
      for (const [position, item] of items.entries()) {
        await client.query(
          `INSERT INTO transport_check_item (tenant_id, branch_id, item_key, label, position, active)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, true)
           ON CONFLICT (tenant_id, item_key) DO UPDATE SET label = excluded.label, position = excluded.position, active = true`,
          [branchId, item.key, item.label, position],
        );
      }
      audit({
        action: 'transport.pre_trip_list_changed',
        entityType: 'transport_check_item',
        branchId,
        summary: `The pre-trip list now has ${items.length} item${items.length === 1 ? '' : 's'}`,
        before: { items: before.rows.filter((r) => r.active).map((r) => ({ key: r.item_key, label: r.label })) },
        after: { items },
      });
    });
    return this.items(tenantId);
  }

  /** One check, from the crew. The same key is the same check, however many times it is sent. */
  async record(tenantId: string, userId: string, body: PreTripCheckInput): Promise<PreTripCheckView & { replayed: boolean }> {
    const key = body.idempotencyKey.trim();
    if (!key) throw new BadRequestException('A check needs an idempotency key.');
    const route = await this.transport.mayActOnRoute(tenantId, userId, body.routeId, 'W');

    const replay = await this.replayOf(tenantId, key, body);
    if (replay) return { ...replay, replayed: true };

    const checkedAt = new Date(body.checkedAt);
    if (checkedAt.getTime() > Date.now() + CLOCK_SKEW_MINUTES * 60_000) {
      throw new BadRequestException('That check is dated in the future. Check the time on this phone.');
    }
    const seen = new Set<string>();
    for (const r of body.results) {
      if (seen.has(r.key)) throw new BadRequestException('The same item is on this check twice.');
      seen.add(r.key);
    }
    const results: PreTripResult[] = body.results.map((r) => ({
      key: r.key,
      label: r.label.trim(),
      passed: r.passed,
      ...(r.note?.trim() ? { note: r.note.trim() } : {}),
    }));
    const failed = results.filter((r) => !r.passed);
    const label = currentContext()?.actorLabel ?? 'The crew';

    try {
      const recorded = await this.db.mutate(async (client, audit) => {
        const { rows: buses } = await client.query<{ id: string | null; label: string | null }>(
          `SELECT v.id, v.registration_no AS label
             FROM transport_route r LEFT JOIN transport_vehicle v ON v.id = r.vehicle_id
            WHERE r.id = $1`,
          [body.routeId],
        );
        const bus = buses[0];
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO transport_pre_trip_check
             (tenant_id, branch_id, route_id, vehicle_id, vehicle_label, direction, service_date, checked_at, check_key, results, failed_count, checked_by, checked_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, ($6::timestamptz AT TIME ZONE 'Asia/Kolkata')::date, $6, $7, $8::jsonb, $9, $10, $11)
           RETURNING id`,
          [route.branch_id, body.routeId, bus?.id ?? null, bus?.label ?? null, body.direction, body.checkedAt, key, JSON.stringify(results), failed.length, userId, label],
        );
        const id = (rows[0] as { id: string }).id;
        audit({
          action: failed.length ? 'transport.pre_trip_failed' : 'transport.pre_trip_passed',
          entityType: 'transport_pre_trip_check',
          entityId: id,
          branchId: route.branch_id,
          summary: failed.length
            ? `Route ${route.code}: ${failed.map((f) => f.label).join(', ')} failed the pre-trip check`
            : `Route ${route.code} passed its pre-trip check`,
          after: { results, idempotencyKey: key },
        });
        return { ...view(await this.one(client, id)), replayed: false };
      });
      if (failed.length) {
        void this.notifications.preTripFailed(tenantId, { id: recorded.id, routeId: body.routeId, branchId: route.branch_id, recordedBy: userId });
      }
      return recorded;
    } catch (error) {
      if ((error as { code?: string; constraint?: string }).constraint === 'transport_pre_trip_check_key_once') {
        const raced = await this.replayOf(tenantId, key, body);
        if (raced) return { ...raced, replayed: true };
      }
      throw error;
    }
  }

  /**
   * The photo of the empty bus (S4-TRA-10), found by the key the phone sent the check
   * with: a phone with no signal never learned the check's id. A photo only, re-encoded
   * so a phone's GPS position does not travel with it. The first photo stands.
   */
  async addPhoto(tenantId: string, userId: string, checkKey: string, bytes: Buffer): Promise<void> {
    const check = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; route_id: string; branch_id: string; has_photo: boolean }>(
        `SELECT c.id, c.route_id, c.branch_id, EXISTS (SELECT 1 FROM transport_pre_trip_photo ph WHERE ph.check_id = c.id) AS has_photo
           FROM transport_pre_trip_check c WHERE c.check_key = $1`,
        [checkKey.trim()],
      );
      return rows[0];
    });
    if (!check) throw new NotFoundException('No such check at this school.');
    await this.transport.mayActOnRoute(tenantId, userId, check.route_id, 'W');
    if (check.has_photo) return;
    const sniffed = sniffUpload(bytes);
    if (sniffed?.kind !== 'photo') throw new UnsupportedMediaTypeException('This must be a photo.');
    if (bytes.length > MAX_UPLOAD_BYTES.photo) throw new BadRequestException('That photo is too large.');
    const clean = await cleanImage(bytes, sniffed.contentType);
    const key = objectKey(tenantId, 'pre-trip-photo', check.id);
    await this.files.put(key, clean.bytes, sniffed.contentType);
    const lost = await this.db.mutate(async (client, audit) => {
      const { rowCount } = await client.query(
        `INSERT INTO transport_pre_trip_photo (tenant_id, branch_id, check_id, photo_key, content_type)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (tenant_id, check_id) DO NOTHING`,
        [check.branch_id, check.id, key, sniffed.contentType],
      );
      if (!rowCount) return true;
      audit({
        action: 'transport.pre_trip_photo_added',
        entityType: 'transport_pre_trip_check',
        entityId: check.id,
        branchId: check.branch_id,
        summary: 'A photo of the empty bus was filed on a pre-trip check',
        after: { contentType: sniffed.contentType, bytes: clean.bytes.length },
      });
      return false;
    });
    if (lost) await this.files.remove(key).catch(() => undefined);
  }

  /** The desk's. Another campus's check and one with no photo answer alike. */
  async openPhoto(tenantId: string, userId: string, checkId: string): Promise<{ stream: ObjectStream; contentType: string }> {
    const reach = await this.transport.campuses(tenantId, userId);
    const photo = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ photo_key: string; content_type: string; branch_id: string }>(
        'SELECT photo_key, content_type, branch_id FROM transport_pre_trip_photo WHERE check_id = $1',
        [checkId],
      );
      return rows[0];
    });
    if (!photo || !(reach.everyone || reach.branchIds.includes(photo.branch_id)) || tenantOf(photo.photo_key) !== tenantId) {
      throw new NotFoundException('This check has no photo.');
    }
    const stream = await this.files.open(photo.photo_key);
    if (!stream) throw new NotFoundException('This check has no photo.');
    return { stream, contentType: photo.content_type };
  }

  private async replayOf(tenantId: string, key: string, body: PreTripCheckInput): Promise<PreTripCheckView | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CheckRow>(
        `SELECT ${COLUMNS} FROM transport_pre_trip_check c JOIN transport_route r ON r.id = c.route_id WHERE c.check_key = $1`,
        [key],
      );
      const first = rows[0];
      if (!first) return null;
      if (first.route_id !== body.routeId) throw new ConflictException('That idempotency key already recorded a check for another route.');
      return view(first);
    });
  }

  private async one(client: PoolClient, id: string): Promise<CheckRow> {
    const { rows } = await client.query<CheckRow>(
      `SELECT ${COLUMNS} FROM transport_pre_trip_check c JOIN transport_route r ON r.id = c.route_id WHERE c.id = $1`,
      [id],
    );
    return rows[0] as CheckRow;
  }

  /** The desk: checks in a date range, paged, with how each item has fared over all of it. */
  async checks(tenantId: string, userId: string, query: PreTripCheckQuery): Promise<PreTripCheckList> {
    const reach = await this.transport.campuses(tenantId, userId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [query.from ?? null, query.to ?? null, query.routeId ?? null, query.failedOnly === true, reach.everyone ? null : reach.branchIds];
      const where = `($1::date IS NULL OR c.service_date >= $1::date)
                 AND ($2::date IS NULL OR c.service_date <= $2::date)
                 AND ($3::uuid IS NULL OR c.route_id = $3::uuid)
                 AND ($5::uuid[] IS NULL OR c.branch_id = ANY($5::uuid[]))`;
      const onlyFailed = '($4::boolean IS NOT TRUE OR c.failed_count > 0)';
      const { rows } = await client.query<CheckRow & { total: string }>(
        `SELECT ${COLUMNS}, count(*) OVER () AS total
           FROM transport_pre_trip_check c JOIN transport_route r ON r.id = c.route_id
          WHERE ${where} AND ${onlyFailed}
          ORDER BY c.checked_at DESC, c.id DESC
          LIMIT $6 OFFSET $7`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      const { rows: counts } = await client.query<{ key: string; label: string; passed: string; failed: string }>(
        `SELECT r.value ->> 'key' AS key,
                max(r.value ->> 'label') AS label,
                count(*) FILTER (WHERE (r.value ->> 'passed')::boolean) AS passed,
                count(*) FILTER (WHERE NOT (r.value ->> 'passed')::boolean) AS failed
           FROM transport_pre_trip_check c, jsonb_array_elements(c.results) r
          WHERE ${where} AND $4::boolean IS NOT NULL
          GROUP BY 1
          ORDER BY failed DESC, label`,
        params,
      );
      return {
        items: rows.map(view),
        total: rows[0] ? Number(rows[0].total) : 0,
        page,
        pageSize,
        byItem: counts.map((c) => ({ key: c.key, label: c.label, passed: Number(c.passed), failed: Number(c.failed) })),
      };
    });
  }
}
