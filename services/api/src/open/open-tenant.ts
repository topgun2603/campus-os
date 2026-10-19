import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/** The open learning tenant's subdomain, seeded by migration 0042. */
export const OPEN_TENANT_SLUG = 'open-learning';

export interface OpenTenantIds {
  readonly tenantId: string;
  readonly branchId: string;
}

/**
 * Where families with no school live.
 *
 * Found by slug through app_resolve_tenant - the keyhole sign-in already uses -
 * and then confirmed to be of the open kind from inside the tenant itself. A
 * school that somehow held the slug would fail that check rather than have
 * strangers signed up into it.
 *
 * Cached once found: the row is seeded by a migration and never changes. A
 * failed lookup is not cached, so a database that comes up late is retried.
 */
@Injectable()
export class OpenTenant {
  private readonly logger = new Logger(OpenTenant.name);
  private found: Promise<OpenTenantIds> | undefined;

  constructor(private readonly db: DatabaseService) {}

  ids(): Promise<OpenTenantIds> {
    this.found ??= this.load().catch((error: unknown) => {
      this.found = undefined;
      throw error;
    });
    return this.found;
  }

  /** Whether a tenant id is the open learning tenant's. */
  async is(tenantId: string): Promise<boolean> {
    return (await this.ids()).tenantId === tenantId;
  }

  private async load(): Promise<OpenTenantIds> {
    const tenantId = await this.db.resolveTenantBySlug(OPEN_TENANT_SLUG);
    if (!tenantId) {
      this.logger.error(`No active tenant on ${OPEN_TENANT_SLUG}; has migration 0042 run?`);
      throw new ServiceUnavailableException('Open learning is not available right now.');
    }

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ kind: string; branch_id: string | null }>(
        `SELECT t.kind, b.id AS branch_id
           FROM tenant t
           LEFT JOIN branch b ON b.tenant_id = t.id AND b.code = 'OPEN'`,
      );
      return rows[0];
    });

    if (row?.kind !== 'open' || !row.branch_id) {
      this.logger.error(`${OPEN_TENANT_SLUG} is not the open learning tenant (kind ${row?.kind}).`);
      throw new ServiceUnavailableException('Open learning is not available right now.');
    }
    return { tenantId, branchId: row.branch_id };
  }
}
