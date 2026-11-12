import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/** The handoff's N/R/W/A. N is the absence of a row, so it is not a level. */
export const LEVELS = ['R', 'W', 'A'] as const;
export type Level = (typeof LEVELS)[number];

/** A implies W implies R, so a matrix cell names the highest level only. */
const RANK: Record<Level, number> = { R: 1, W: 2, A: 3 };

export const isLevel = (value: string): value is Level =>
  (LEVELS as readonly string[]).includes(value);

/**
 * The modules about money: what a family is charged and pays, what the school
 * collects and settles, and what it pays its staff (S2-PAY-10).
 *
 * Named so that a question asked of "money" in general - the approval queue,
 * which is not one module's - asks it of the same set the parent-reach test
 * walks. On these, anything that is not a row the caller reaches is read only
 * through a grant that names no scope; see PermissionRequirement.unscoped.
 */
export const MONEY_MODULES: ReadonlySet<string> = new Set([
  'fee_structure',
  'invoicing_payments',
  'fee_payments',
  'course_purchases',
  'staff_hr_payroll',
  // Donations to the school (S4-API-10): campaigns, donors' money and PANs, 80G receipts.
  'donations',
  // The group P&L (S4-GRP-02): every campus's income, expenses and receivables.
  'group_finance',
]);

export interface PermissionQuery {
  readonly tenantId: string;
  readonly userId: string;
  readonly module: string;
  readonly level: Level;
  /**
   * Count only grants that name no scope - the whole school, or a whole
   * campus. See PermissionRequirement.unscoped for why a route about no one
   * child asks this.
   */
  readonly unscoped?: boolean;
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

/** The paid Claude add-on's module: the one the gate opens on the platform's switch (S4-API-03). */
export const CLAUDE_ADDON_MODULE = 'claude_addon';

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
            AND (g.valid_until IS NULL OR g.valid_until > now())
            -- A grant narrowed to particular children reaches those children's
            -- rows; asked about the school's money as a whole, it holds
            -- nothing (S2-PAY-10).
            AND ($3::boolean IS NOT TRUE OR g.scope IS NULL)
            -- A disabled login keeps its grants, so enabling it gives them
            -- back, but holds nothing while disabled: an access token issued
            -- before it was disabled stops working now (S4-API-66).
            AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = g.user_id AND u.status = 'disabled')`,
        [query.userId, query.module, query.unscoped === true],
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
  async modulesAtLeast(
    tenantId: string,
    userId: string,
    level: Level,
    options: { unscoped?: boolean } = {},
  ): Promise<string[]> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{ module: string; level: Level }>(
        `SELECT DISTINCT p.module, p.level
           FROM role_grant g
           JOIN role_permission p
             ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1
            AND app_tenant_has_module(g.tenant_id, p.module)
            AND g.valid_from <= now()
            AND (g.valid_until IS NULL OR g.valid_until > now())
            AND ($2::boolean IS NOT TRUE OR g.scope IS NULL)
            AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = g.user_id AND u.status = 'disabled')`,
        [userId, options.unscoped === true],
      );
      return result.rows;
    });

    const strong = rows.filter((r) => RANK[r.level] >= RANK[level]).map((r) => r.module);
    return [...new Set(strong)];
  }

  /**
   * Whether the school's plan, and only the plan, has closed this module -
   * or, for the Claude add-on, whether the platform has not switched it on.
   *
   * Asked after a refusal, to say why - the refusal itself is already decided
   * by `app_tenant_has_module` inside every lookup above. Fails open to false
   * so a database error here costs a less helpful message, never a different
   * answer: the caller is refused either way.
   */
  async closedByPlan(tenantId: string, module: string): Promise<boolean> {
    try {
      return await this.db.withTenant(tenantId, async (client) => {
        // The Claude add-on is the gate's one extra flag (0135): bought beside a
        // plan, so what closes it is the platform's switch, not the plan.
        const sql =
          module === CLAUDE_ADDON_MODULE
            ? 'SELECT NOT app_tenant_claude_on($1) AS closed'
            : 'SELECT app_tenant_plan_closes($1, $2) AS closed';
        const { rows } = await client.query<{ closed: boolean }>(
          sql,
          module === CLAUDE_ADDON_MODULE ? [tenantId] : [tenantId, module],
        );
        return rows[0]?.closed === true;
      });
    } catch (error) {
      this.logger.error(`Plan lookup failed: ${(error as Error).message}`);
      return false;
    }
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
