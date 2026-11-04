import type { PoolClient } from 'pg';

/**
 * What a seller pays (S4-MKT-09, ADR-0032): pure arithmetic and the dated numbers,
 * so the checkout, the month's charge and the tests cannot each decide it differently.
 */
export interface SellerPricing {
  subscriptionPaise: number;
  thresholdPaise: number;
  defaultRateBp: number;
  gstRateBp: number;
  dueDays: number;
  graceDays: number;
}

/** The owner's numbers (2026-11-04), until an operator sets others. */
export const DEFAULT_SELLER_PRICING: SellerPricing = {
  subscriptionPaise: 499_00,
  thresholdPaise: 10_000_00,
  defaultRateBp: 500,
  gstRateBp: 1800,
  dueDays: 7,
  graceDays: 7,
};

interface PricingRow {
  subscription_paise: string;
  threshold_paise: string;
  default_rate_bp: number;
  gst_rate_bp: number;
  due_days: number;
  grace_days: number;
}

/** The numbers in force at a moment. The caller's transaction must be in the platform tenant. */
export async function pricingAt(client: PoolClient, at: Date = new Date()): Promise<SellerPricing> {
  const { rows } = await client.query<PricingRow>(
    `SELECT subscription_paise, threshold_paise, default_rate_bp, gst_rate_bp, due_days, grace_days
       FROM seller_pricing WHERE effective_from <= $1 ORDER BY effective_from DESC LIMIT 1`,
    [at],
  );
  const r = rows[0];
  if (!r) return DEFAULT_SELLER_PRICING;
  return { subscriptionPaise: Number(r.subscription_paise), thresholdPaise: Number(r.threshold_paise), defaultRateBp: r.default_rate_bp, gstRateBp: r.gst_rate_bp, dueDays: r.due_days, graceDays: r.grace_days };
}

/** The month an instant falls in, by the calendar in India, as "2026-11-01". */
export function monthOf(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * How much of an order pays commission on its leg: only the part of it above the
 * threshold. `before` is the month's sales without it. The first ₹10,000 is settled at
 * month end, if the month ends over the line at all.
 */
export function commissionBase(before: number, taxable: number, threshold: number): number {
  return Math.min(taxable, Math.max(0, before + taxable - threshold));
}

export interface MonthCharge {
  kind: 'subscription' | 'commission' | 'waived';
  commissionDue: number;
  base: number;
  baseGst: number;
  total: number;
}

/**
 * One seller's month. Over the line: commission on all of the sales, less what legs took,
 * and no subscription. At or under it: the subscription, less anything a leg took on sales
 * later cancelled. The buyer's fee collected in cash is passed on either way. Never below
 * nothing: a leg that took too much is for a refund to put right, not a negative bill.
 */
export function monthCharge(input: { sales: number; taken: number; rateBp: number; pricing: SellerPricing; waived: boolean; cashFee: number }): MonthCharge {
  const { sales, taken, rateBp, pricing, waived, cashFee } = input;
  const over = sales > pricing.thresholdPaise;
  const commissionDue = over ? Math.floor((sales * rateBp) / 10000) : 0;
  const owed = over ? commissionDue - taken : waived ? 0 : pricing.subscriptionPaise - taken;
  const base = Math.max(0, owed);
  const baseGst = Math.floor((base * pricing.gstRateBp + 5000) / 10000);
  return { kind: over ? 'commission' : waived ? 'waived' : 'subscription', commissionDue, base, baseGst, total: base + baseGst + cashFee };
}

/** Adds days to a "YYYY-MM-DD" and gives the same back. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The month after a "YYYY-MM-01". */
export function nextMonth(month: string): string {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}

/** A seller with a charge past its last day is out of search and takes no new orders (ADR-0032 rule 8). */
export const NOT_HIDDEN = `NOT EXISTS (SELECT 1 FROM seller_charge hidden WHERE hidden.vendor_id = v.id AND hidden.state = 'due' AND hidden.hidden_after < (now() AT TIME ZONE 'Asia/Kolkata')::date)`;
