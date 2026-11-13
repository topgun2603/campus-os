import type { IssueView, ItemView, MovementKind } from './inventory.source.js';

/** The ceiling the ledger accepts for one unit's cost: ₹1,00,00,000 in paise. */
const MAX_COST_PAISE = 1_000_000_000;

/**
 * Rupees typed into a field, as whole paise: "12.5" is 1250. `null` for an empty
 * field (the cost is optional) and `NaN` for something that is not an amount, so
 * a caller cannot mistake a typo for "no cost". Money never passes through a
 * float: the digits are split on the point.
 */
export function rupeesToPaise(text: string): number | null {
  const s = text.trim().replace(/^₹\s*/, '').replaceAll(',', '');
  if (s === '') return null;
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return Number.NaN;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return paise > MAX_COST_PAISE ? Number.NaN : paise;
}

/** A whole number of units from a field: `NaN` when it is not one, so 0 and "abc" are both refused. */
export function wholeUnits(text: string): number {
  return /^\d{1,7}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
}

/** A fresh key for one opening of a dialog: a retry of the same click is the same hand-over. */
export function freshKey(): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  return c?.randomUUID ? c.randomUUID() : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** What a return says, checked before it is sent; the API checks again and its sentence wins. */
export type ReturnProblem = 'none' | 'tooMany' | 'needsReason' | 'invalid';

export function returnProblem(
  parts: { returned: number; lost: number; damaged: number },
  outstanding: number,
  reason: string,
): ReturnProblem | null {
  const { returned, lost, damaged } = parts;
  if ([returned, lost, damaged].some((n) => !Number.isInteger(n) || n < 0)) return 'invalid';
  const total = returned + lost + damaged;
  if (total === 0) return 'none';
  if (total > outstanding) return 'tooMany';
  if (lost + damaged > 0 && reason.trim().length < 3) return 'needsReason';
  return null;
}

export type StockFilters = { query: string; category: string; kind: '' | ItemView['kind']; lowOnly: boolean };

/** The stock table's rows after the toolbar: the API returns every item in one list. */
export function filterItems(items: readonly ItemView[], f: StockFilters): ItemView[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(
    (i) =>
      (q === '' || i.name.toLowerCase().includes(q) || (i.category ?? '').toLowerCase().includes(q)) &&
      (f.category === '' || (i.category ?? '') === f.category) &&
      (f.kind === '' || i.kind === f.kind) &&
      (!f.lowOnly || i.low),
  );
}

/** The distinct categories in use, for the filter and the item form's suggestions. */
export function categoriesOf(items: readonly ItemView[]): string[] {
  return [...new Set(items.map((i) => i.category).filter((c): c is string => Boolean(c)))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** Whether an item can be handed out: in use, and with something on the shelf. */
export function canIssue(item: Pick<ItemView, 'active' | 'onHand'>): boolean {
  return item.active && item.onHand > 0;
}

/** A held issue past its due day. The API says so; a consumable has no due day. */
export function isLate(issue: Pick<IssueView, 'overdue' | 'state'>): boolean {
  return issue.state === 'held' && issue.overdue;
}

/**
 * The sign a ledger line shows: what it did to the shelf. Lost and damaged units
 * left the shelf when they were issued, so those two lines change nothing there.
 */
export function movementSign(kind: MovementKind, qty: number): '+' | '-' | '' {
  if (kind === 'received' || kind === 'returned') return '+';
  if (kind === 'corrected') return qty < 0 ? '-' : '+';
  if (kind === 'issued' || kind === 'written_off') return '-';
  return '';
}
