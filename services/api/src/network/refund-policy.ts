/**
 * The refund promise made to a network buyer before they pay (owner decision
 * C7): their money back in full within seven days of paying, as long as they
 * have watched less than a fifth of the course. Outside that, the platform
 * decides - which is a dispute, and S3-API-51's to handle.
 *
 * The terms are copied onto every purchase when it is opened
 * (network_purchase.refund_days and refund_watch_limit_bp), so a learner holds
 * the terms they were shown even if these numbers change. This function reads
 * the copy, never the constants, for a purchase that exists.
 */
export const NETWORK_REFUND_DAYS = 7;
/** Basis points of the course watched: 2000 is 20%. Strictly under it qualifies. */
export const NETWORK_REFUND_WATCH_LIMIT_BP = 2000;

export const NETWORK_REFUND_POLICY =
  `A full refund within ${NETWORK_REFUND_DAYS} days of paying, if you have watched less than ` +
  `${NETWORK_REFUND_WATCH_LIMIT_BP / 100}% of the course. Anything else is decided by Realtime Schools, ` +
  'not by the seller.';

export type NetworkRefundRefusal = 'not_paid' | 'window_closed' | 'watched_too_much';

export interface NetworkRefundTerms {
  status: string;
  paidAt: Date | null;
  refundDays: number;
  watchLimitBp: number;
  watchedBp: number;
}

export type NetworkRefundDecision =
  | { allowed: true; until: Date }
  | { allowed: false; reason: NetworkRefundRefusal; until: Date | null };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the policy alone grants a refund, at `now`.
 *
 * The window is measured from the moment of payment, to the millisecond:
 * seven days is 168 hours, not "until the end of the seventh calendar day",
 * because a calendar day is a time zone's and the buyer and seller may not
 * share one. Exactly at the end of the window is outside it.
 */
export function networkRefundDecision(
  terms: NetworkRefundTerms,
  now: Date = new Date(),
): NetworkRefundDecision {
  if (terms.status !== 'paid' || !terms.paidAt) {
    return { allowed: false, reason: 'not_paid', until: null };
  }
  const until = new Date(terms.paidAt.getTime() + terms.refundDays * DAY_MS);
  if (now.getTime() >= until.getTime()) return { allowed: false, reason: 'window_closed', until };
  if (terms.watchedBp >= terms.watchLimitBp) {
    return { allowed: false, reason: 'watched_too_much', until };
  }
  return { allowed: true, until };
}
