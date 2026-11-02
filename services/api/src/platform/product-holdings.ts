import type { PoolClient } from 'pg';
import { isProductKey, modulesOfProducts, type ProductKey } from './products';

export interface ProductChangeRow {
  school_id: string;
  product_key: string;
  held: boolean;
  effective_from: Date;
}

/** What one school holds at a moment, read the way the gate reads it (0235). */
export interface Holding {
  /** Some product change is in force: the school is gated by products, not its plan. */
  byProducts: boolean;
  held: { key: ProductKey; since: Date }[];
}

/**
 * Every product change on file, oldest first. Called from the platform tenant,
 * where tenant_product_change lives; a school's session reads none.
 */
export async function readProductChanges(client: PoolClient, schoolId?: string): Promise<ProductChangeRow[]> {
  const { rows } = await client.query<ProductChangeRow>(
    `SELECT school_id, product_key, held, effective_from
       FROM tenant_product_change
      WHERE $1::uuid IS NULL OR school_id = $1
      ORDER BY school_id, effective_from, product_key`,
    [schoolId ?? null],
  );
  return rows;
}

/**
 * What a school holds at a moment: per product, the latest change whose
 * moment has passed - the rule app_tenant_plan_modules applies. `since` is
 * when the current run of holding began, not the last row that repeated it.
 */
export function holdingAt(changes: readonly ProductChangeRow[], schoolId: string, at: Date): Holding {
  const latest = new Map<string, ProductChangeRow>();
  const since = new Map<string, Date>();
  for (const c of changes) {
    if (c.school_id !== schoolId || c.effective_from.getTime() > at.getTime()) continue;
    const before = latest.get(c.product_key);
    if (c.held && !before?.held) since.set(c.product_key, c.effective_from);
    latest.set(c.product_key, c);
  }
  const held = [...latest.values()]
    .filter((c) => c.held && isProductKey(c.product_key))
    .map((c) => ({ key: c.product_key as ProductKey, since: since.get(c.product_key) ?? c.effective_from }));
  return { byProducts: latest.size > 0, held };
}

/**
 * The modules what a school bought allows it: its products when it is gated
 * by them, otherwise the plan's list, otherwise null (nothing on file closes
 * nothing). The school's own switch is applied by the caller.
 */
export function offeredModules(holding: Holding, planModules: readonly string[] | null): string[] | null {
  if (holding.byProducts) return modulesOfProducts(holding.held.map((h) => h.key));
  return planModules ? [...planModules] : null;
}
