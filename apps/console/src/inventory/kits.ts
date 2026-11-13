import { rupeesToPaise, wholeUnits } from './inventory.js';
import type { KitClass, KitLineInput, KitLineView, KitView } from './kits.source.js';

/** A group of kit cards: one standard, or one staff designation. */
export interface KitGroup {
  key: string;
  kind: 'class' | 'staff';
  title: string;
  kits: KitView[];
}

const natural = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/**
 * Class kits under their standard in the school's own order (the class list's
 * ordinal when it is known, else Grade 2 before Grade 10), then staff kits under
 * their designation. Within a group: whole-class kits first, then by section,
 * then by name.
 */
export function groupKits(kits: readonly KitView[], classes: readonly KitClass[] = []): KitGroup[] {
  const order = new Map(classes.map((c) => [c.id, c.ordinal]));
  const groups = new Map<string, KitGroup>();
  for (const kit of kits) {
    const key = kit.forKind === 'class' ? `class:${kit.classId ?? kit.className ?? ''}` : `staff:${(kit.designation ?? '').toLowerCase()}`;
    const title = (kit.forKind === 'class' ? kit.className : kit.designation) ?? '';
    const group = groups.get(key) ?? { key, kind: kit.forKind, title, kits: [] };
    group.kits.push(kit);
    groups.set(key, group);
  }
  const all = [...groups.values()];
  for (const g of all) {
    g.kits.sort((a, b) => natural(a.sectionName ?? '', b.sectionName ?? '') || natural(a.name, b.name));
  }
  const rank = (g: KitGroup): number => {
    const id = g.kits[0]?.classId;
    return id && order.has(id) ? (order.get(id) as number) : Number.MAX_SAFE_INTEGER;
  };
  return all.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'class' ? -1 : 1;
    return (a.kind === 'class' ? rank(a) - rank(b) : 0) || natural(a.title, b.title);
  });
}

/** "2026-27" and the years either side, for the year picker when the school's own list is not readable. */
export function yearsAround(year: string): string[] {
  const m = /^(\d{4})-\d{2}$/.exec(year);
  if (!m) return [year];
  const start = Number(m[1]);
  const name = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  return [name(start + 1), name(start), name(start - 1)];
}

/** Every year to offer, newest first and once each. */
export function yearChoices(...lists: readonly (readonly string[])[]): string[] {
  return [...new Set(lists.flat().filter((y) => /^\d{4}-\d{2}$/.test(y)))].sort((a, b) => b.localeCompare(a));
}

/** The terms a campus already has kits in that year: the API lists no terms, so these are what can be offered. */
export function knownTerms(kits: readonly KitView[], branchId: string, academicYear: string): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const k of kits) {
    if (k.termId && k.termName && k.branchId === branchId && k.academicYear === academicYear) seen.set(k.termId, k.termName);
  }
  return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => natural(a.name, b.name));
}

/** Whole paise as the rupees a person types back: 12550 is "125.50", 12500 is "125". */
export function paiseToRupeesText(paise: number | null): string {
  if (paise === null) return '';
  const whole = Math.trunc(paise / 100);
  const part = paise % 100;
  return part === 0 ? String(whole) : `${whole}.${String(part).padStart(2, '0')}`;
}

/** One row of the Lines dialog, as typed. */
export interface LineDraft {
  /** A stable key for React; the API's line id when the row came from the kit. */
  key: string;
  itemId: string;
  qty: string;
  charged: boolean;
  price: string;
}

export function draftsOf(lines: readonly KitLineView[]): LineDraft[] {
  return [...lines]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((l) => ({ key: l.id, itemId: l.itemId, qty: String(l.qty), charged: l.charged, price: paiseToRupeesText(l.pricePaise) }));
}

export type LineProblem =
  | { kind: 'item'; row: number }
  | { kind: 'duplicate'; row: number }
  | { kind: 'qty'; row: number }
  | { kind: 'price'; row: number };

/**
 * The typed rows as the API's body - quantity a whole number, a charged line's
 * rupees as integer paise and a free line with no price - or the first row that
 * is not ready (1-based). The order of the rows is the order of the checklist.
 */
export function linesInput(rows: readonly LineDraft[]): { lines: KitLineInput[] } | { problem: LineProblem } {
  const lines: KitLineInput[] = [];
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const row = i + 1;
    if (!r.itemId) return { problem: { kind: 'item', row } };
    if (seen.has(r.itemId)) return { problem: { kind: 'duplicate', row } };
    seen.add(r.itemId);
    const qty = wholeUnits(r.qty);
    if (!(qty >= 1 && qty <= 10_000)) return { problem: { kind: 'qty', row } };
    if (r.charged) {
      const paise = rupeesToPaise(r.price);
      if (paise === null || Number.isNaN(paise) || paise < 1 || paise > 100_000_000) return { problem: { kind: 'price', row } };
      lines.push({ itemId: r.itemId, qty, charged: true, pricePaise: paise });
    } else {
      lines.push({ itemId: r.itemId, qty, charged: false, pricePaise: null });
    }
  }
  return { lines };
}

/** What one person is charged for the typed rows, in paise, or null while a price is not readable. */
export function draftTotalPaise(rows: readonly LineDraft[]): number | null {
  let total = 0;
  for (const r of rows) {
    if (!r.charged) continue;
    const paise = rupeesToPaise(r.price);
    const qty = wholeUnits(r.qty);
    if (paise === null || Number.isNaN(paise) || Number.isNaN(qty)) return null;
    total += paise * qty;
  }
  return total;
}

/** Move row `from` one place up (-1) or down (+1); out of range leaves the list alone. */
export function moveRow<T>(rows: readonly T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (from < 0 || from >= rows.length || to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row as T);
  return next;
}
