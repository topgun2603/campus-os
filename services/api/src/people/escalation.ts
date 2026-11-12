/**
 * Never above the giver's own (S4-API-63).
 *
 * A person may give a role only when, on every module that role carries, they
 * themselves hold at least the level it gives. Otherwise anybody who may
 * manage people could make themselves - or a friend - whatever they liked:
 * a clerk with roles_audit W grants the principal role to their own second
 * login, and the matrix means nothing.
 *
 * Pure, so the rule is tested on its own and the service only has to supply
 * the two sides.
 */

/** R < W < A, as permission.service ranks them: A implies W implies R. */
const RANK: Record<string, number> = { R: 1, W: 2, A: 3 };

const WORD: Record<string, string> = { R: 'read', W: 'write', A: 'approve' };

export interface Cell {
  readonly module: string;
  readonly level: string;
}

export interface Shortfall {
  readonly module: string;
  /** What the role gives. */
  readonly gives: string;
  /** What the giver holds, or null for nothing. */
  readonly holds: string | null;
}

/**
 * The strongest level per module across a set of cells - what a person holds
 * when their grants carry several roles.
 */
export function strongest(cells: readonly Cell[]): Map<string, string> {
  const best = new Map<string, string>();
  for (const cell of cells) {
    const rank = RANK[cell.level];
    if (rank === undefined) continue;
    const current = best.get(cell.module);
    if (current === undefined || rank > (RANK[current] ?? 0)) best.set(cell.module, cell.level);
  }
  return best;
}

/**
 * Every module where the role gives more than the giver holds. Empty: the
 * giver may give it. A level this codebase does not know is treated as above
 * anybody's, so an unknown value can never let a grant through.
 */
export function shortfalls(giver: ReadonlyMap<string, string>, role: readonly Cell[]): Shortfall[] {
  const out: Shortfall[] = [];
  for (const cell of role) {
    const needs = RANK[cell.level] ?? Number.POSITIVE_INFINITY;
    const holds = giver.get(cell.module) ?? null;
    const has = holds === null ? 0 : (RANK[holds] ?? 0);
    if (has < needs) out.push({ module: cell.module, gives: cell.level, holds });
  }
  return out.sort((a, b) => a.module.localeCompare(b.module));
}

/** The first shortfall in a sentence, plus how many more. Null when there are none. */
export function why(missing: readonly Shortfall[]): string | null {
  const first = missing[0];
  if (!first) return null;
  const gives = WORD[first.gives] ?? first.gives;
  const holds = first.holds === null ? 'nothing' : (WORD[first.holds] ?? first.holds);
  const more = missing.length > 1 ? `, and ${missing.length - 1} more module(s) above your own` : '';
  return `It gives ${gives} on ${first.module}; you hold ${holds}${more}.`;
}
