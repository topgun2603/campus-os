import { PLUG_IN_MODULES, type PlugInModuleKey } from './plug-in-modules';
import {
  holdingAt,
  offeredModules,
  switchedOffAt,
  type ModuleSwitchRow,
  type ProductChangeRow,
} from './product-holdings';
import { PRODUCT_KEYS, type ProductKey } from './products';
import type { PlanPackage } from './plan-package';

/**
 * Editing a package that schools are on (S4-API-62, ADR-0033 as amended
 * 2026-11-12): what the edit writes for one school, worked out in memory
 * before anything is written, so the data check and the refusal come first.
 *
 * Product changes and module switches are insert-only, one row per key per
 * moment. So an edit never rewrites what is on file: it writes corrections.
 *
 * - From now, for a school whose plan in force is the edited one: every key
 *   the edit changed is set to what the new package says.
 * - At each future plan change of an affected school: a change onto the
 *   edited plan gets the new package at its moment too (its rows were written
 *   when it was scheduled, from the old package); a change onto any other
 *   plan keeps exactly what it would have given the school before the edit,
 *   because its own rows only wrote what differed from the old package.
 *
 * A future moment already has rows (one per key per moment), so its
 * corrections land a millisecond after the last row the school has in the
 * second that follows it. For one millisecond at that moment the school holds
 * the package as it was; nothing reads at that resolution.
 *
 * Only keys the edit changed are touched. A school's own extra (a module an
 * operator switched on for it alone) is left as it is unless the edit is
 * about that very module.
 */

/** A product (`p:`) or an optional module (`m:`) a package sets for a school. */
export type PackageKey = `p:${ProductKey}` | `m:${PlugInModuleKey}`;

/** What a package sets: every product held or not, and each optional module of its products on or off. */
export function targetOf(pkg: PlanPackage): Map<PackageKey, boolean> {
  const out = new Map<PackageKey, boolean>();
  for (const key of PRODUCT_KEYS) out.set(`p:${key}`, pkg.products.includes(key));
  for (const m of PLUG_IN_MODULES) {
    if (m.core || !pkg.products.includes(m.product)) continue;
    out.set(`m:${m.key}`, pkg.optionalModules.includes(m.key));
  }
  return out;
}

/**
 * The keys an edit changes: a product now held or no longer held, and an
 * optional module of the new package's products whose setting is new. The
 * switches of a product the package drops are not touched: without the
 * product they open nothing, as assignment leaves them.
 */
export function changedKeys(was: PlanPackage, now: PlanPackage): PackageKey[] {
  const before = targetOf(was);
  return [...targetOf(now)].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);
}

export interface Moment {
  at: Date;
  /** The plan change at this moment is onto the edited plan (or it is "now" for a school on it). */
  edited: boolean;
}

export interface Correction {
  kind: 'product' | 'module';
  key: string;
  value: boolean;
  at: Date;
  /** The plan moment it belongs to. */
  moment: Date;
  edited: boolean;
}

export interface SchoolPlan {
  corrections: Correction[];
  /** The modules this edit closes for the school, now or at a coming moment, that its own switch leaves open. */
  closed: string[];
}

const byTime = <T extends { effective_from: Date }>(rows: T[]): T[] =>
  rows.sort((a, b) => a.effective_from.getTime() - b.effective_from.getTime());

function valueAt(
  changes: readonly ProductChangeRow[],
  switches: readonly ModuleSwitchRow[],
  schoolId: string,
  key: PackageKey,
  at: Date,
): boolean {
  const name = key.slice(2);
  if (key.startsWith('p:')) {
    let held = false;
    for (const c of changes) {
      if (c.school_id === schoolId && c.product_key === name && c.effective_from.getTime() <= at.getTime()) held = c.held;
    }
    return held;
  }
  let enabled = true; // absent is on (0236)
  for (const s of switches) {
    if (s.school_id === schoolId && s.module_key === name && s.effective_from.getTime() <= at.getTime()) enabled = s.enabled;
  }
  return enabled;
}

const openAt = (
  changes: readonly ProductChangeRow[],
  switches: readonly ModuleSwitchRow[],
  schoolId: string,
  at: Date,
): string[] => offeredModules(holdingAt(changes, schoolId, at), true, switchedOffAt(switches, schoolId, at)) ?? [];

const WINDOW_MS = 1_000;

/** When corrections for a moment land: at it, or a millisecond after the school's last row in the second after it. */
function correctionTime(
  changes: readonly ProductChangeRow[],
  switches: readonly ModuleSwitchRow[],
  schoolId: string,
  moment: Date,
): Date {
  const from = moment.getTime();
  let last = -Infinity;
  for (const r of [...changes, ...switches]) {
    if (r.school_id !== schoolId) continue;
    const t = r.effective_from.getTime();
    if (t >= from && t < from + WINDOW_MS && t > last) last = t;
  }
  return new Date(last === -Infinity ? from : Math.max(from, last + 1));
}

/**
 * One school's corrections and what they close. `changes` and `switches` are
 * the school's rows on file, oldest first; `moments` its plan moments from
 * now on.
 */
export function planSchool(
  schoolId: string,
  changes: readonly ProductChangeRow[],
  switches: readonly ModuleSwitchRow[],
  moments: readonly Moment[],
  changed: readonly PackageKey[],
  target: ReadonlyMap<PackageKey, boolean>,
  reachable: (module: string) => boolean,
): SchoolPlan {
  const nextChanges = byTime([...changes]);
  const nextSwitches = byTime([...switches]);
  const corrections: Correction[] = [];
  const closed = new Set<string>();
  for (const moment of [...moments].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const at = correctionTime(nextChanges, nextSwitches, schoolId, moment.at);
    for (const key of changed) {
      const current = valueAt(nextChanges, nextSwitches, schoolId, key, at);
      const wanted = moment.edited ? target.get(key)! : valueAt(changes, switches, schoolId, key, at);
      if (current === wanted) continue;
      const kind = key.startsWith('p:') ? 'product' : 'module';
      const name = key.slice(2);
      corrections.push({ kind, key: name, value: wanted, at, moment: moment.at, edited: moment.edited });
      if (kind === 'product') {
        nextChanges.push({ school_id: schoolId, product_key: name, held: wanted, effective_from: at });
      } else {
        nextSwitches.push({ school_id: schoolId, module_key: name, enabled: wanted, effective_from: at });
      }
    }
    byTime(nextChanges);
    byTime(nextSwitches);
    const after = openAt(nextChanges, nextSwitches, schoolId, at);
    for (const m of openAt(changes, switches, schoolId, at)) if (!after.includes(m) && reachable(m)) closed.add(m);
  }
  return { corrections, closed: [...closed] };
}
