import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { Client, Pool } from 'pg';
import type { PoolClient } from 'pg';
import { currentContext, NoTenantContextError } from './tenant-context';
import type { RequestContext } from './tenant-context';
import { UnauditedMutationError, writeAuditEvents } from './audit';
import type { AuditEvent, AuditRecorder } from './audit';

/** Rejected before it can reach set_config, where it would fail as a cast error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every database statement in this service runs inside a transaction that has
 * declared its tenant. Nothing else is offered, because a plain `query()`
 * method would be the one path around row level security, and it would be used.
 *
 * The connection is `ai_school_app`: not a superuser, and not the owner of any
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
      application_name: 'ai-school-api',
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

      // mutate() layers the audit_event write on top of this, inside the same
      // transaction, so that a failed audit rolls the mutation back with it.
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
   * The way to change anything.
   *
   * The callback is handed an `audit` function alongside the client, and must
   * call it. A mutation that records nothing throws - not because recording is
   * polite, but because an unexplained change in a school's fee ledger is worse
   * than no change at all.
   *
   * Making `audit` a parameter rather than a separate call afterwards is the
   * point: there is no version of this method that forgets, and no window in
   * which the mutation has committed and the record has not. The events are
   * written on the same connection, inside the same transaction, before COMMIT.
   *
   *     await db.mutate(async (client, audit) => {
   *       const { rows } = await client.query('UPDATE ... RETURNING *');
   *       audit({ action: 'branch.renamed', entityType: 'branch',
   *               entityId: rows[0].id, before, after: rows[0] });
   *       return rows[0];
   *     });
   */
  async mutate<T>(
    fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>,
  ): Promise<T> {
    const context = currentContext();
    if (!context) throw new NoTenantContextError();
    return this.mutateAsTenant(context, fn);
  }

  /** `mutate` for work with no request behind it - a scheduled job, a webhook. */
  async mutateAsTenant<T>(
    context: RequestContext,
    fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>,
  ): Promise<T> {
    return this.withTenant(context.tenantId, async (client) => {
      const events: AuditEvent[] = [];
      const result = await fn(client, (event) => events.push(event));

      // Checked before the audit write rather than after the callback returns,
      // so the error names the actual mistake instead of surfacing as an empty
      // INSERT that silently does nothing.
      if (!events.length) throw new UnauditedMutationError();

      await writeAuditEvents(client, context, events);
      return result;
    });
  }

  /**
   * Maps a school's subdomain to its id, before anyone is authenticated.
   *
   * Signing in cannot have a tenant context - establishing one is what signing
   * in is for - and row level security correctly returns nothing from `tenant`
   * without it. This calls a SECURITY DEFINER function that takes a slug and
   * returns an id or nothing, reading no other column and no other table.
   *
   * It is a named, single-purpose method for the same reason there is no
   * general `query()`: the exception is auditable precisely because it is the
   * only one, and it can give away nothing but which subdomains exist - which
   * DNS already answers.
   */
  async resolveTenantBySlug(slug: string): Promise<string | null> {
    const { rows } = await this.getPool().query<{ id: string | null }>(
      'SELECT app_resolve_tenant($1) AS id',
      [slug],
    );
    return rows[0]?.id ?? null;
  }

  /**
   * Maps an aggregator's reference to a payment and the school it belongs to.
   *
   * The second and only other exception to "every statement declares its
   * tenant", and it is here for the same reason as the first: a payment
   * webhook arrives with no token, no session and no school, so the tenant
   * cannot be known until the payment is found and the payment cannot be read
   * until the tenant is known.
   *
   * Like `resolveTenantBySlug` this calls a SECURITY DEFINER function that
   * takes one opaque value and returns two ids, reading no other column and
   * no other table. What a caller learns is which row and which school - not
   * the amount, not the invoice, not the student. Everything the webhook does
   * afterwards runs inside `mutateAsTenant` like any other write.
   *
   * It is a named, single-purpose method rather than a general query for the
   * same reason: the exceptions are auditable precisely because they are few
   * enough to list.
   */
  async resolvePaymentByRef(
    provider: string,
    ref: string,
  ): Promise<{ id: string; tenantId: string } | null> {
    const { rows } = await this.getPool().query<{ id: string; tenant_id: string }>(
      'SELECT id, tenant_id FROM app_resolve_payment($1, $2)',
      [provider, ref],
    );
    const row = rows[0];
    return row ? { id: row.id, tenantId: row.tenant_id } : null;
  }

  /**
   * A school's payout account from its linked account id, for Route's
   * `account.*` webhook (S2-PAY-19, 0205): one opaque id in, a row and a
   * school out. Creators' accounts are not answered; theirs are found through
   * the platform's KYC queue.
   */
  async resolvePayoutAccountByRef(
    provider: string,
    ref: string,
  ): Promise<{ id: string; tenantId: string } | null> {
    const { rows } = await this.getPool().query<{ id: string; tenant_id: string }>(
      'SELECT id, tenant_id FROM app_resolve_payout_account($1, $2)',
      [provider, ref],
    );
    const row = rows[0];
    return row ? { id: row.id, tenantId: row.tenant_id } : null;
  }

  /**
   * The same, from a captured attempt's id (`pay_...`) rather than the
   * order's, for a transfer webhook whose source names the attempt
   * (S2-PAY-07). The same SECURITY DEFINER shape: one opaque id in, a row
   * and a school out (0078).
   */
  async resolvePaymentByAttempt(
    provider: string,
    attempt: string,
  ): Promise<{ id: string; tenantId: string } | null> {
    const { rows } = await this.getPool().query<{ id: string; tenant_id: string }>(
      'SELECT id, tenant_id FROM app_resolve_payment_attempt($1, $2)',
      [provider, attempt],
    );
    const row = rows[0];
    return row ? { id: row.id, tenantId: row.tenant_id } : null;
  }

  /**
   * The oldest build of one app the API still serves, and where to send an
   * older one.
   *
   * Another named exception to "every statement declares its tenant", for
   * the forced-upgrade gate: it runs on every request from a phone,
   * including sign-in, where there is no tenant yet, and the platform's floor
   * is a row in a tenant the caller is never in. Like the others it calls a
   * SECURITY DEFINER function that takes a flavor and an optional school and
   * returns a number and a link, neither of them a secret.
   */
  async appBuildFloor(
    flavor: string,
    tenantId: string | null,
  ): Promise<{ minimumBuild: number | null; storeUrl: string | null }> {
    const { rows } = await this.getPool().query<{
      minimum_build: number | null;
      store_url: string | null;
    }>('SELECT minimum_build, store_url FROM app_build_floor_for($1, $2)', [
      flavor,
      tenantId && UUID.test(tenantId) ? tenantId : null,
    ]);
    const row = rows[0];
    return { minimumBuild: row?.minimum_build ?? null, storeUrl: row?.store_url ?? null };
  }

  /**
   * Maps a video provider's upload or asset id to our content_video row and
   * the school it belongs to.
   *
   * `resolvePaymentByRef` again, for the video webhook (S3-OPS-01, 0045): it
   * arrives with no token and no school, and the tenant is found from ids we
   * stored when we created the upload - never from anything the payload says
   * about itself. One opaque value in, two ids out, nothing else read.
   */
  async resolveVideoByRef(
    provider: string,
    uploadId: string | null,
    assetId: string | null,
  ): Promise<{ id: string; tenantId: string } | null> {
    if (!uploadId && !assetId) return null;
    const { rows } = await this.getPool().query<{ id: string; tenant_id: string }>(
      'SELECT id, tenant_id FROM app_resolve_video($1, $2, $3)',
      [provider, uploadId, assetId],
    );
    const row = rows[0];
    return row ? { id: row.id, tenantId: row.tenant_id } : null;
  }

  /**
   * Every school on this deployment, for a platform operator choosing
   * one to open.
   *
   * Another exception to "every statement declares its tenant", and the
   * only one whose caller is a person rather than a webhook. Support is signed into the platform tenant, which is not
   * a school, so row level security correctly shows them nothing -
   * and they cannot choose a school to open without seeing the list.
   *
   * Like the others this calls a SECURITY DEFINER function that
   * takes nothing, reads one table and returns four columns. What it
   * gives away is which schools exist. Opening one is a separate act
   * that writes a row the school can see.
   *
   * The API checks that the caller is an operator before calling this;
   * the function's job is to bound what a mistake costs.
   */
  async listSchools(): Promise<
    { id: string; slug: string; name: string; createdAt: Date }[]
  > {
    const { rows } = await this.getPool().query<{
      id: string;
      slug: string;
      name: string;
      created_at: Date;
    }>('SELECT id, slug, name, created_at FROM app_list_schools()');
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      createdAt: row.created_at,
    }));
  }

  /**
   * Whether a support session is still open, asked on every request
   * that claims one.
   *
   * This is what makes the grant a row rather than a claim. A token
   * that carried its own authority would be valid until it expired,
   * wherever it had got to; this is read per request, so ending a
   * session takes effect on the next call.
   */
  async impersonationIsLive(tenantId: string, grantId: string, operatorId: string): Promise<boolean> {
    return (await this.liveImpersonation(tenantId, grantId, operatorId)) !== null;
  }

  /**
   * The live grant itself: whom it acts as (null for a whole-school support
   * session), whether that is read-only, and when it stops (S4-PLT-03).
   * Null when it has ended, expired, or never existed.
   */
  async liveImpersonation(
    tenantId: string,
    grantId: string,
    operatorId: string,
  ): Promise<{ targetUserId: string | null; readOnly: boolean; expiresAt: Date } | null> {
    if (!UUID.test(tenantId) || !UUID.test(grantId) || !UUID.test(operatorId)) return null;
    return this.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        target_user_id: string | null;
        read_only: boolean;
        expires_at: Date;
      }>(
        `SELECT target_user_id, read_only, expires_at FROM impersonation_grant
          WHERE id = $1 AND operator_user_id = $2
            AND ended_at IS NULL AND expires_at > now()`,
        [grantId, operatorId],
      );
      const row = rows[0];
      return row
        ? { targetUserId: row.target_user_id, readOnly: row.read_only, expiresAt: row.expires_at }
        : null;
    });
  }

  /**
   * The platform tenant's id, or null on a deployment with none.
   *
   * Another named keyhole (0116), for work with no platform user behind it -
   * a capture webhook, a seller's refund - that writes the platform's own
   * commission invoice. One id out, nothing else read; what is written there
   * afterwards is under that tenant's row level security like anything else.
   */
  async platformTenantId(): Promise<string | null> {
    const { rows } = await this.getPool().query<{ id: string | null }>('SELECT app_platform_tenant() AS id');
    return rows[0]?.id ?? null;
  }

  /** Whether this tenant is the platform rather than a school. */
  async isPlatformTenant(tenantId: string): Promise<boolean> {
    return this.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ kind: string }>('SELECT kind FROM tenant');
      return rows[0]?.kind === 'platform';
    });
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

  /**
   * Notifications on one fixed channel, for as long as the caller wants them.
   *
   * The fourth exception to "every statement declares its tenant", and the
   * narrowest: LISTEN reads no table and no row. What arrives is whatever a
   * trigger chose to say with pg_notify - for `chat_seat` (0059), four ids and
   * a word, never a message - and the caller routes it to the connections of
   * the one person it names. Nothing here can be used to read data.
   *
   * A connection of its own rather than one from the pool, because LISTEN
   * belongs to a session: a pooled client would hand the subscription to
   * whichever request borrowed it next. Reconnects with a growing delay when
   * the connection drops, because a listener that died quietly is a socket
   * that stops saying seats ended - which the delivery rule does not depend on,
   * and a handset would still be told late.
   */
  listen(channel: 'chat_seat', onPayload: (payload: string) => void): { close(): Promise<void> } {
    const connectionString = process.env['DATABASE_URL'];
    let client: Client | undefined;
    let closed = false;
    let delay = 500;
    let timer: NodeJS.Timeout | undefined;

    const connect = async (): Promise<void> => {
      if (closed || !connectionString) return;
      const next = new Client({ connectionString, application_name: 'ai-school-api-listen' });
      next.on('notification', (message) => {
        if (message.channel === channel && message.payload) onPayload(message.payload);
      });
      next.on('error', (error) => {
        this.logger.warn(`Listener on ${channel} dropped: ${error.message}`);
        retry();
      });
      try {
        await next.connect();
        // A fixed identifier, never interpolated from input: `channel` is a
        // literal type, so there is nothing to quote.
        await next.query(`LISTEN ${channel}`);
        if (closed) {
          await next.end();
          return;
        }
        client = next;
        delay = 500;
      } catch (error) {
        this.logger.warn(`Could not listen on ${channel}: ${(error as Error).message}`);
        await next.end().catch(() => undefined);
        retry();
      }
    };

    const retry = (): void => {
      if (closed || timer) return;
      const stale = client;
      client = undefined;
      void stale?.end().catch(() => undefined);
      timer = setTimeout(() => {
        timer = undefined;
        void connect();
      }, delay);
      timer.unref();
      delay = Math.min(delay * 2, 30_000);
    };

    void connect();

    return {
      close: async () => {
        closed = true;
        if (timer) clearTimeout(timer);
        await client?.end().catch(() => undefined);
      },
    };
  }

  async onModuleDestroy(): Promise<void> {
    // Nothing to close if no query was ever made - which is the case for the
    // process that only emits the OpenAPI contract.
    await this.pool?.end();
  }
}
