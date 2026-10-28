import type { AddonTier } from './addon.source.js';

/**
 * What the Claude add-on costs, as ADR-0017 estimates it, per student per
 * year in rupees. Estimates, not prices: the screens say so beside each one.
 */
export const TIERS: readonly AddonTier[] = ['haiku', 'sonnet', 'opus', 'auto'];

export const COST_PER_STUDENT_YEAR_INR: Record<AddonTier, string> = {
  haiku: '₹5',
  sonnet: '₹100',
  opus: '₹200–320',
  auto: '₹20–40',
};

/**
 * Rupees to a dollar, roughly. A constant on purpose: the cap is stored in
 * dollars and the screen labels the rupee figure "approx." rather than
 * pretend to a live rate it does not have.
 */
export const APPROX_INR_PER_USD = 88;

/** The API's bounds on the cap (ChooseClaudeAddon.monthlyCapUsd). */
export const MIN_CAP_USD = 0.01;
export const MAX_CAP_USD = 100000;

export type CapProblem = 'notNumber' | 'negative' | 'zero' | 'tooHigh' | 'cents';

/**
 * The cap as typed: blank is no cap; otherwise dollars to the cent, between
 * a cent and 100,000. Checked here so a refusal is plain and sent nowhere.
 */
export function capFromInput(raw: string): { cap: number | null } | { problem: CapProblem } {
  const text = raw.trim();
  if (text === '') return { cap: null };
  const n = Number(text);
  if (!Number.isFinite(n)) return { problem: 'notNumber' };
  if (n < 0) return { problem: 'negative' };
  if (n === 0) return { problem: 'zero' };
  if (n > MAX_CAP_USD) return { problem: 'tooHigh' };
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return { problem: 'cents' };
  return { cap: Math.round(n * 100) / 100 };
}

export const usd = (n: number): string => `$${n.toFixed(2)}`;

/** The dollars as rupees at the approximate rate, whole rupees. */
export const approxInr = (dollars: number): string =>
  `₹${Math.round(dollars * APPROX_INR_PER_USD).toLocaleString('en-IN')}`;

export const when = (iso: string): string => iso.slice(0, 16).replace('T', ' ');
