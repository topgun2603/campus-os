import type { PoolClient } from 'pg';
import { isPlugInModuleKey, plugInModule, type PlugInModuleKey } from './plug-in-modules';
import { isProductKey, modulesOfProducts, type ProductKey } from './products';

export interface ProductChangeRow {
  school_id: string;
  product_key: string;
  held: boolean;
  effective_from: Date;
}

/** What one school holds at a moment, read the way the gate reads it (0235). */
export interface Holding {
  /** Some product change is in force: the products decide what the school opens. */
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
 * The modules what a school bought allows it, read the way the gate reads it
 * (0276): its products when a product change is in force; nothing when only a
 * plan is on file (a plan alone opens nothing since ADR-0033); otherwise null
 * (nothing on file closes nothing). The school's own switch is applied by the
 * caller.
 *
 * `switchedOff` are the optional plug-in modules switched off in force
 * (0236): their keys leave the list.
 */
export function offeredModules(
  holding: Holding,
  planOnFile: boolean,
  switchedOff: readonly PlugInModuleKey[] = [],
): string[] | null {
  if (holding.byProducts) {
    const off = new Set<string>(switchedOff.flatMap((k) => plugInModule(k).permissionKeys));
    return modulesOfProducts(holding.held.map((h) => h.key)).filter((m) => !off.has(m));
  }
  return planOnFile ? [] : null;
}

// ------------------------------------------------- optional module switches (0236)

export interface ModuleSwitchRow {
  school_id: string;
  module_key: string;
  enabled: boolean;
  effective_from: Date;
}

export async function readModuleSwitches(client: PoolClient, schoolId?: string): Promise<ModuleSwitchRow[]> {
  const { rows } = await client.query<ModuleSwitchRow>(
    `SELECT school_id, module_key, enabled, effective_from
       FROM tenant_module_switch
      WHERE $1::uuid IS NULL OR school_id = $1
      ORDER BY school_id, effective_from, module_key`,
    [schoolId ?? null],
  );
  return rows;
}

/** Per optional module, the switch in force for a school at a moment; absent is on. */
export function switchesAt(
  switches: readonly ModuleSwitchRow[],
  schoolId: string,
  at: Date,
): Map<PlugInModuleKey, { enabled: boolean; since: Date }> {
  const out = new Map<PlugInModuleKey, { enabled: boolean; since: Date }>();
  for (const s of switches) {
    if (s.school_id !== schoolId || s.effective_from.getTime() > at.getTime() || !isPlugInModuleKey(s.module_key)) continue;
    out.set(s.module_key, { enabled: s.enabled, since: s.effective_from });
  }
  return out;
}

/** The optional modules switched off for a school at a moment. */
export const switchedOffAt = (switches: readonly ModuleSwitchRow[], schoolId: string, at: Date): PlugInModuleKey[] =>
  [...switchesAt(switches, schoolId, at)].filter(([, s]) => !s.enabled).map(([k]) => k);
