import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/** The handoff's N/R/W/A. N is the absence of a row, so it is not a level. */
export const LEVELS = ['R', 'W', 'A'] as const;
export type Level = (typeof LEVELS)[number];

/** A implies W implies R, so a matrix cell names the highest level only. */
const RANK: Record<Level, number> = { R: 1, W: 2, A: 3 };

export const isLevel = (value: string): value is Level =>
  (LEVELS as readonly string[]).includes(value);

export interface PermissionQuery {
  readonly tenantId: string;
  readonly userId: string;
  readonly module: string;
  readonly level: Level;
}

export interface ModuleAccess {
  readonly level: Level;
  /** Fields this user may not see in this module. Empty means all of them. */
  readonly deniedFields: readonly string[];
}

/**
 * Answers "may this person do this to this module", from role_permission.
 *
 * One query, no second service. The person's roles come from role_grant rather
 * than from the token: the token's roles claim is up to fifteen minutes old,
 * and a revoked role should stop working when it is revoked, not when the
 * holder's next access token is issued.
 *
 * Row level security applies here as everywhere else, so a check can only ever
 * see the current tenant's grants and the current tenant's matrix - the
 * isolation is not something this class has to remember.
 *
 * Three things must agree before an answer is yes: the school has the module,
 * a role of theirs reaches it, and the grant is inside its validity window.
 */
@Injectable()
export class PermissionService {
  private readonly logger = new Logger(PermissionService.name);

  constructor(private readonly db: DatabaseService) {}

  /**
   * The strongest level this person holds on a module, and the fields hidden
   * from them, or null when they hold nothing at all.
   *
   * Field masks intersect rather than union: a person holding two roles sees a
   * field if EITHER role may see it. Denying because one of someone's roles is
   * restricted would make holding an extra role reduce access, which is not
   * what anybody means by granting one.
   */
  async accessTo(query: Omit<PermissionQuery, 'level'>): Promise<ModuleAccess | null> {
    const rows = await this.db.withTenant(query.tenantId, async (client) => {
      const result = await client.query<{ level: Level; field_mask: { deny?: string[] } | null }>(
        `SELECT p.level, p.field_mask
           FROM role_grant g
           JOIN role_permission p
             ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1
            AND p.module = $2
            -- Whether the school has the module at all, which is upstream of
            -- who may use it. A principal with approve on transport at a
            -- school without Transport is answering the wrong question: the
            -- matrix says what their role reaches, this says what exists.
            AND app_tenant_has_module(g.tenant_id, p.module)
            AND g.valid_from <= now()
            AND (g.valid_until IS NULL OR g.valid_until > now())`,
        [query.userId, query.module],
      );
      return result.rows;
    });

    if (!rows.length) return null;

    let best: Level = 'R';
    for (const row of rows) if (RANK[row.level] > RANK[best]) best = row.level;

    // A role with no mask sees everything, so it clears the denial entirely.
    const masks = rows.map((r) => new Set(r.field_mask?.deny ?? []));
    const denied = masks.some((m) => m.size === 0)
      ? []
      : [...masks[0]!].filter((field) => masks.every((m) => m.has(field)));

    return { level: best, deniedFields: denied };
  }

  /**
   * Every module this person holds at least `level` on.
   *
   * `accessTo` answers "may I, here", which is the question a guard asks
   * because a route names its module in a decorator. An approval queue asks
   * the inverse - "what is waiting on me" - and the modules are the answer
   * rather than the input. Listing them client-side by calling `accessTo`
   * ten times would be ten round trips to build one WHERE clause, and the
   * screen that shows the queue loads it on every page view.
   */
  async modulesAtLeast(tenantId: string, userId: string, level: Level): Promise<string[]> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{ module: string; level: Level }>(
        `SELECT DISTINCT p.module, p.level
           FROM role_grant g
           JOIN role_permission p
             ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1
            AND app_tenant_has_module(g.tenant_id, p.module)
            AND g.valid_from <= now()
            AND (g.valid_until IS NULL OR g.valid_until > now())`,
        [userId],
      );
      return result.rows;
    });

    const strong = rows.filter((r) => RANK[r.level] >= RANK[level]).map((r) => r.module);
    return [...new Set(strong)];
  }

  /** True when this person holds at least the level asked for. */
  async isAllowed(query: PermissionQuery): Promise<boolean> {
    try {
      const access = await this.accessTo(query);
      return access !== null && RANK[access.level] >= RANK[query.level];
    } catch (error) {
      // Fail closed, as before. A check that cannot reach the database must not
      // decide that the answer is yes.
      this.logger.error(`Permission check failed, denying: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * Removes the fields this person may not see.
   *
   * Returning a record with fields removed rather than refusing the record is
   * the behaviour the handoff describes: a class teacher opening a student
   * still gets the student, without the medical and counsellor notes.
   */
  redact<T extends Record<string, unknown>>(row: T, denied: readonly string[]): Partial<T> {
    if (!denied.length) return row;
    const out: Record<string, unknown> = { ...row };
    for (const field of denied) delete out[field];
    return out as Partial<T>;
  }
}
