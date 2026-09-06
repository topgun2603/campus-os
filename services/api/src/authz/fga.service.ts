import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { OpenFgaClient } from '@openfga/sdk';
import { AUTHORIZATION_MODEL, LEVELS, moduleObject, roleObject, userObject } from './model';
import type { Level } from './model';

/** One store per deployment, found by name so nothing has to carry an id in env. */
export const STORE_NAME = 'ai-school';

export interface PermissionQuery {
  readonly tenantId: string;
  readonly userId: string;
  /** Role keys from the access token, supplied as contextual tuples. */
  readonly roles: readonly string[];
  readonly module: string;
  readonly level: Level;
}

/**
 * Asks OpenFGA whether someone may do something.
 *
 * The user-to-role edge is passed with each check as a contextual tuple rather
 * than stored. role_grant in Postgres is the record of who holds what, written
 * in the same transaction as its audit event; copying it into a second system
 * would be a dual write with no transaction spanning the two, and they would
 * disagree the first time half of it failed.
 *
 * What OpenFGA does hold is the part that is genuinely a graph and genuinely
 * school-authored: which roles reach which modules, at which level.
 */
@Injectable()
export class FgaService implements OnModuleDestroy {
  private readonly logger = new Logger(FgaService.name);
  private client: OpenFgaClient | undefined;
  private storeId: Promise<string> | undefined;

  private api(): OpenFgaClient {
    this.client ??= new OpenFgaClient({
      apiUrl: process.env['OPENFGA_API_URL'] ?? 'http://127.0.0.1:8080',
    });
    return this.client;
  }

  /**
   * Finds the store by name, once. An id in the environment would be one more
   * thing to keep in step across development, CI and every deployment.
   */
  private async resolveStoreId(): Promise<string> {
    this.storeId ??= (async () => {
      const { stores } = await this.api().listStores();
      const store = stores.find((s) => s.name === STORE_NAME);
      if (!store) {
        throw new Error(
          `No OpenFGA store named "${STORE_NAME}". Run \`pnpm fga:sync\` to create it.`,
        );
      }
      return store.id;
    })();
    return this.storeId;
  }

  /**
   * True when the check succeeds. Any failure - OpenFGA down, no store, a
   * malformed model - is false.
   *
   * Failing closed is the only defensible choice. An authorization service that
   * grants access when it cannot reach its authority is worse than one that is
   * simply absent, because it looks like it is working.
   */
  async isAllowed(query: PermissionQuery): Promise<boolean> {
    try {
      const storeId = await this.resolveStoreId();
      const client = new OpenFgaClient({
        apiUrl: process.env['OPENFGA_API_URL'] ?? 'http://127.0.0.1:8080',
        storeId,
      });

      const { allowed } = await client.check({
        user: userObject(query.userId),
        relation: LEVELS[query.level],
        object: moduleObject(query.tenantId, query.module),
        // The edges that exist only for this question: which roles this person
        // holds, according to the token they presented.
        contextualTuples: query.roles.map((roleKey) => ({
          user: userObject(query.userId),
          relation: 'assignee',
          object: roleObject(query.tenantId, roleKey),
        })),
      });

      return allowed === true;
    } catch (error) {
      this.logger.error(`Permission check failed, denying: ${(error as Error).message}`);
      return false;
    }
  }

  // ------------------------------------------------------------------ sync

  /** Creates the store and writes the model if they are not already there. */
  async ensureStoreAndModel(): Promise<{ storeId: string; modelId: string }> {
    const client = this.api();
    const { stores } = await client.listStores();
    const existing = stores.find((s) => s.name === STORE_NAME);
    const storeId = existing?.id ?? (await client.createStore({ name: STORE_NAME })).id;

    const scoped = new OpenFgaClient({
      apiUrl: process.env['OPENFGA_API_URL'] ?? 'http://127.0.0.1:8080',
      storeId,
    });

    const written = await scoped.writeAuthorizationModel(
      AUTHORIZATION_MODEL as unknown as Parameters<OpenFgaClient['writeAuthorizationModel']>[0],
    );

    this.storeId = Promise.resolve(storeId);
    return { storeId, modelId: written.authorization_model_id };
  }

  /**
   * Replaces one school's matrix with the tuples given.
   *
   * Written as delete-then-write rather than a diff: the matrix is small, and a
   * diff that gets the deletions wrong leaves a role holding access nobody can
   * see in the file that is supposed to describe it.
   */
  async replaceTenantMatrix(
    storeId: string,
    tenantId: string,
    tuples: readonly { roleKey: string; module: string; level: Level }[],
    /**
     * Every module this call is authoritative for - not only the ones being
     * granted. Without it, a cell removed from the matrix could never be
     * noticed, because nothing would look at the module it used to be on.
     */
    knownModules: readonly string[],
  ): Promise<{ written: number; removed: number }> {
    const client = new OpenFgaClient({
      apiUrl: process.env['OPENFGA_API_URL'] ?? 'http://127.0.0.1:8080',
      storeId,
    });

    // Read one module object at a time.
    //
    // read({}) returns the first page of the whole store, which looks right on
    // an empty one and silently stops seeing this tenant's tuples as the store
    // fills - a sync that then reports "nothing to remove" while a withdrawn
    // grant stays live. OpenFGA will not accept a type-only filter either
    // (`module:` alone is rejected without a user), and it cannot filter by a
    // prefix within an object id. Reading each object is precise, and bounded
    // by the number of modules rather than by the size of the store.
    const stale: { user: string; relation: string; object: string }[] = [];
    for (const moduleKey of knownModules) {
      let continuationToken: string | undefined;
      do {
        const page = await client.read(
          { object: moduleObject(tenantId, moduleKey) },
          { continuationToken, pageSize: 100 },
        );
        for (const t of page.tuples) {
          stale.push({ user: t.key.user, relation: t.key.relation, object: t.key.object });
        }
        continuationToken = page.continuation_token || undefined;
      } while (continuationToken);
    }

    const wanted = tuples.map((t) => ({
      user: `${roleObject(tenantId, t.roleKey)}#assignee`,
      relation: LEVELS[t.level],
      object: moduleObject(tenantId, t.module),
    }));

    const same = (a: { user: string; relation: string; object: string }) =>
      (b: { user: string; relation: string; object: string }) =>
        a.user === b.user && a.relation === b.relation && a.object === b.object;

    const toDelete = stale.filter((s) => !wanted.some(same(s)));
    const toWrite = wanted.filter((w) => !stale.some(same(w)));

    if (toDelete.length) await client.write({ deletes: toDelete }, { storeId });
    if (toWrite.length) await client.write({ writes: toWrite }, { storeId });

    return { written: toWrite.length, removed: toDelete.length };
  }

  onModuleDestroy(): void {
    this.client = undefined;
    this.storeId = undefined;
  }
}
