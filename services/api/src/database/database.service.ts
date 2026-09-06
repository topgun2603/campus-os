import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { currentContext, NoTenantContextError } from './tenant-context';

/** Rejected before it can reach set_config, where it would fail as a cast error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every database statement in this service runs inside a transaction that has
 * declared its tenant. Nothing else is offered, because a plain `query()`
 * method would be the one path around row level security, and it would be used.
 *
 * The connection is `vidyalay_app`: not a superuser, and not the owner of any
 * table. Postgres exempts both from row level security, so connecting as either
 * would leave every policy in place and enforcing nothing.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | undefined;

  /**
   * The pool is created on first use, not in the constructor.
   *
   * Constructing it eagerly would mean the class cannot exist without
   * DATABASE_URL, and the OpenAPI emitter boots the whole application to read
   * its routes - so generating the contract would have required a database
   * connection string, coupling a build artifact to runtime configuration.
   *
   * The service still fails fast when it is actually run: main.ts checks the
   * configuration before it starts listening. What is deferred is the pool, not
   * the check.
   */
  private getPool(): Pool {
    if (this.pool) return this.pool;

    const connectionString = process.env['DATABASE_URL'];
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL is not set. Copy .env.example to .env and start the local stack ' +
          'with `pnpm db:up`.',
      );
    }

    this.pool = new Pool({
      connectionString,
      // Named so that pg_stat_activity distinguishes API connections from a
      // migration or a psql session during an incident.
      application_name: 'vidyalay-api',
      max: Number(process.env['DATABASE_POOL_MAX'] ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    // A pool error is emitted on idle clients and is fatal if unhandled.
    this.pool.on('error', (error) => {
      this.logger.error(`Idle client error: ${error.message}`);
    });

    return this.pool;
  }

  /**
   * Runs `fn` in a transaction scoped to one tenant.
   *
   * Two details matter and are easy to get wrong:
   *
   * `set_config(name, value, true)` is SET LOCAL, so the setting is discarded
   * when the transaction ends. Plain SET would persist on the pooled connection
   * and become the next request's tenant - a cross-tenant leak that appears
   * only under load, when connections are actually reused.
   *
   * It is also the parameterised form. `SET LOCAL app.tenant_id = ...` accepts
   * no parameters, so using it would mean interpolating an identifier into SQL.
   */
  async withTenant<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!UUID.test(tenantId)) {
      throw new Error(`Refusing to open a transaction for a malformed tenant id: ${tenantId}`);
    }

    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);

      // S1-DAT-04 attaches the audit_event write here, so that a failed audit
      // rolls the mutation back with it.
      const result = await fn(client);

      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        // The original error is the useful one; losing it to a failed rollback
        // would leave no explanation of what actually went wrong.
        this.logger.error(`Rollback failed: ${(rollbackError as Error).message}`);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  /** The same thing, for the tenant of the request currently being served. */
  async withCurrentTenant<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const context = currentContext();
    if (!context) throw new NoTenantContextError();
    return this.withTenant(context.tenantId, fn);
  }

  /**
   * Whether the database is reachable. Deliberately not tenant-scoped and
   * deliberately not exposed as a query escape hatch - it runs one fixed
   * statement and returns a boolean.
   */
  async isReachable(): Promise<boolean> {
    try {
      await this.getPool().query('SELECT 1');
      return true;
    } catch (error) {
      this.logger.warn(`Database unreachable: ${(error as Error).message}`);
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    // Nothing to close if no query was ever made - which is the case for the
    // process that only emits the OpenAPI contract.
    await this.pool?.end();
  }
}
