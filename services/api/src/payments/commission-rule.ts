/**
 * Which commission rule prices a sale (S4-PAY-02, ADR-0020).
 *
 * A pure function, beside sale-split.ts, so the precedence is stated once and
 * tested on its own, and the checkout, the creator's rate page and the
 * operators' preview cannot each decide it their own way.
 *
 * **Most specific scope wins.** A course rule beats a creator rule beats a
 * category rule beats the default. Among the rules of that one scope, the
 * latest to start wins - a promotion begun yesterday over the override set
 * last year. A rule with an end is a promotion: when it ends, whatever was in
 * force under it - an older rule of the same scope, or the next scope down -
 * prices the sale again.
 *
 * **From inclusive, to exclusive.** A rule from 10:00 to 12:00 prices a sale at
 * 10:00 and not one at 12:00, so back-to-back windows never overlap or leave a
 * gap.
 *
 * The seller's kind is a filter, not a scope: a school's sale is priced by
 * school rules alone, a creator's by creator rules alone.
 */

export const COMMISSION_SCOPES = ['course', 'creator', 'category', 'default'] as const;
export type CommissionScope = (typeof COMMISSION_SCOPES)[number];
export type SellerKind = 'school' | 'creator';

export interface CommissionRule {
  readonly id: string;
  readonly sellerKind: SellerKind;
  readonly scope: CommissionScope;
  /** default: null; category: slug; creator: seller tenant id; course: entry id. */
  readonly scopeRef: string | null;
  readonly rateBp: number;
  readonly gstRateBp: number;
  readonly platformAccountRef: string | null;
  readonly effectiveFrom: Date;
  readonly effectiveTo: Date | null;
  readonly promoLabel: string | null;
}

/** The sale being priced: who sells it, what it is, and when. */
export interface CommissionSubject {
  readonly sellerKind: SellerKind;
  readonly courseRef: string;
  readonly creatorRef: string;
  readonly categoryRef: string | null;
  readonly at: Date;
}

export function inForce(rule: CommissionRule, at: Date): boolean {
  const t = at.getTime();
  return rule.effectiveFrom.getTime() <= t && (rule.effectiveTo === null || t < rule.effectiveTo.getTime());
}

/** The reference a scope matches on this sale; null when the sale has none. */
function refFor(subject: CommissionSubject, scope: CommissionScope): string | null {
  switch (scope) {
    case 'course':
      return subject.courseRef;
    case 'creator':
      return subject.sellerKind === 'creator' ? subject.creatorRef : null;
    case 'category':
      return subject.categoryRef;
    case 'default':
      return null;
  }
}

/**
 * The rule that prices [subject], or null when no rule of the seller's kind
 * is in force at all - which the checkout refuses rather than guess.
 */
export function resolveCommission(
  rules: readonly CommissionRule[],
  subject: CommissionSubject,
): CommissionRule | null {
  for (const scope of COMMISSION_SCOPES) {
    const ref = refFor(subject, scope);
    if (scope !== 'default' && ref === null) continue;
    let best: CommissionRule | null = null;
    for (const rule of rules) {
      if (rule.sellerKind !== subject.sellerKind || rule.scope !== scope) continue;
      if (rule.scopeRef !== ref || !inForce(rule, subject.at)) continue;
      if (!best || rule.effectiveFrom.getTime() > best.effectiveFrom.getTime()) best = rule;
    }
    if (best) return best;
  }
  return null;
}
