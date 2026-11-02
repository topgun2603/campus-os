import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { APP_FLAVORS, defaultStoreUrl } from './app-build';
import type { AppFlavor } from './app-build';
import type { AppBuildFloor, AppBuildFloorList, AppBuildUsageList } from './releases.dto';

interface Floor {
  readonly minimumBuild: number | null;
  readonly storeUrl: string;
}

/**
 * How long a floor is believed before it is read again.
 *
 * The gate runs on every request a phone makes, and the floor changes a few
 * times a year. Thirty seconds means a raised floor reaches every instance
 * within half a minute, and a busy instance reads the table about twice a
 * minute per school instead of on every request.
 */
const TTL_MS = 30_000;

@Injectable()
export class ReleasesService {
  private readonly cache = new Map<string, { floor: Floor; until: number }>();

  constructor(private readonly db: DatabaseService) {}

  /** The floor a phone of this flavor is held to, for this school or none. */
  async floorFor(flavor: AppFlavor, tenantId: string | null): Promise<Floor> {
    const key = `${flavor}:${tenantId ?? '-'}`;
    const hit = this.cache.get(key);
    if (hit && hit.until > Date.now()) return hit.floor;

    const found = await this.db.appBuildFloor(flavor, tenantId);
    const floor = {
      minimumBuild: found.minimumBuild,
      storeUrl: found.storeUrl ?? defaultStoreUrl(flavor),
    };
    this.cache.set(key, { floor, until: Date.now() + TTL_MS });
    return floor;
  }

  /**
   * Which builds phones are on, per app, across every school, beside the
   * platform's floor (S4-PLT-25). Counts only, from app_platform_app_builds.
   */
  async usage(platformTenantId: string): Promise<AppBuildUsageList> {
    const [floors, rows] = await Promise.all([
      this.list(platformTenantId),
      this.db.withTenant(platformTenantId, async (client) =>
        (
          await client.query<{ flavour: string; build: number; devices: string; active_7d: string; schools: string }>(
            'SELECT * FROM app_platform_app_builds()',
          )
        ).rows,
      ),
    ]);
    return {
      items: floors.items.map((floor) => {
        const min = floor.minimumBuild;
        const builds = rows
          .filter((r) => r.flavour === floor.flavor)
          .map((r) => ({
            build: r.build,
            devices: Number(r.devices),
            active7d: Number(r.active_7d),
            schools: Number(r.schools),
            belowFloor: min !== null && r.build < min,
          }))
          .sort((a, b) => b.build - a.build);
        return {
          flavor: floor.flavor,
          minimumBuild: min,
          storeUrl: floor.storeUrl,
          devices: builds.reduce((n, b) => n + b.devices, 0),
          active7d: builds.reduce((n, b) => n + b.active7d, 0),
          belowFloor: builds.filter((b) => b.belowFloor).reduce((n, b) => n + b.devices, 0),
          newestBuild: builds[0]?.build ?? null,
          builds,
        };
      }),
    };
  }

  /** The rows this tenant has set, beside what each flavor is held to. */
  async list(tenantId: string): Promise<AppBuildFloorList> {
    const own = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ flavor: AppFlavor; minimum_build: number }>(
        'SELECT flavor, minimum_build FROM app_build_floor WHERE tenant_id = $1',
        [tenantId],
      );
      return new Map(rows.map((row) => [row.flavor, row.minimum_build]));
    });

    const items: AppBuildFloor[] = [];
    for (const flavor of APP_FLAVORS) {
      this.cache.delete(`${flavor}:${tenantId}`);
      const effective = await this.floorFor(flavor, tenantId);
      items.push({
        flavor,
        minimumBuild: own.get(flavor) ?? null,
        effectiveMinimumBuild: effective.minimumBuild,
        storeUrl: effective.storeUrl,
      });
    }
    return { items };
  }

  /**
   * Sets this tenant's floor for one app - the platform's when the caller is
   * signed into the platform tenant, a school's otherwise. Which one it is was
   * decided by the controller that called this; the row lands in the caller's
   * own tenant either way, under row level security.
   */
  async set(
    tenantId: string,
    userId: string,
    flavor: AppFlavor,
    minimumBuild: number,
    storeUrl: string | null,
    scope: 'platform' | 'school',
  ): Promise<AppBuildFloor> {
    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ minimum_build: number; store_url: string | null }>(
        'SELECT minimum_build, store_url FROM app_build_floor WHERE tenant_id = $1 AND flavor = $2',
        [tenantId, flavor],
      );

      await client.query(
        `INSERT INTO app_build_floor (tenant_id, flavor, minimum_build, store_url, updated_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, flavor) DO UPDATE
            SET minimum_build = excluded.minimum_build,
                store_url = excluded.store_url,
                updated_by_user_id = excluded.updated_by_user_id`,
        [tenantId, flavor, minimumBuild, storeUrl, userId],
      );

      const previous = before.rows[0];
      audit({
        action: scope === 'platform' ? 'app_build_floor.platform_set' : 'app_build_floor.school_set',
        entityType: 'app_build_floor',
        summary:
          `The ${flavor} app's ${scope} floor was set to build ${minimumBuild}` +
          (previous ? `, from ${previous.minimum_build}` : ''),
        before: previous
          ? { flavor, minimumBuild: previous.minimum_build, storeUrl: previous.store_url }
          : undefined,
        after: { flavor, minimumBuild, storeUrl },
      });
    });

    // Every school's entry for this flavor, when the platform's floor moved.
    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(`${flavor}:`)) this.cache.delete(key);
    }

    const effective = await this.floorFor(flavor, scope === 'school' ? tenantId : null);
    return {
      flavor,
      minimumBuild,
      effectiveMinimumBuild: effective.minimumBuild,
      storeUrl: effective.storeUrl,
    };
  }
}
