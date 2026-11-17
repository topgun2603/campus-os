import type { CampaignView, DonationView } from './alumni.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The few rules the screen knows ahead of the API, so it does not offer what
 * it already knows will be refused. The API remains the boundary: these
 * mirror services/api/src/alumni/tax-80g.ts and must change with it.
 */

/** Section 80G(5D): cash above Rs 2,000 is never 80G. Paise. */
export const CASH_80G_LIMIT_PAISE = 200_000;
/** Above this, an 80G receipt needs the donor's PAN. Paise. */
export const PAN_REQUIRED_ABOVE_PAISE = 200_000;

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const HOLDER = new Set(['P', 'C', 'H', 'F', 'A', 'T', 'B', 'L', 'J', 'G']);

/** Upper-cased, spaces out. Empty when nothing was typed. */
export function normalisePan(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function isValidPan(value: string): boolean {
  const pan = normalisePan(value);
  return PAN.test(pan) && HOLDER.has(pan.charAt(3));
}

/** Whether cash of this amount can carry 80G at all. */
export function cashBars80g(mode: string, amountPaise: number): boolean {
  return mode === 'cash' && amountPaise > CASH_80G_LIMIT_PAISE;
}

/** Whether the form must have a PAN before it can be sent. */
export function panNeeded(input: { wants80g: boolean; mode: string; amountPaise: number }): boolean {
  if (!input.wants80g || cashBars80g(input.mode, input.amountPaise)) return false;
  return input.amountPaise > PAN_REQUIRED_ABOVE_PAISE;
}

/** Rupees typed in a box ("2,50,000" or "2500.50") as paise, or null. */
export function paiseOf(text: string): number | null {
  const clean = text.replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const paise = Math.round(Number(clean) * 100);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

/** Paise as the Indian grouping writes them: ₹2,50,000 or ₹2,500.50. */
export function money(paise: number, locale = 'en-IN'): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString(intlTag(locale), {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** Short form for a KPI: ₹38.2L, ₹1.2Cr, ₹42,000. */
export function compactMoney(paise: number): string {
  const rupees = paise / 100;
  if (rupees >= 1_00_00_000) return `₹${(rupees / 1_00_00_000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (rupees >= 1_00_000) return `₹${(rupees / 1_00_000).toFixed(1).replace(/\.0$/, '')}L`;
  return `₹${Math.round(rupees).toLocaleString('en-IN')}`;
}

/** How far a campaign is towards its goal, 0-100; null with no goal. */
export function progress(campaign: Pick<CampaignView, 'goalPaise' | 'raisedPaise'>): number | null {
  if (!campaign.goalPaise) return null;
  return Math.max(0, Math.min(100, Math.round((campaign.raisedPaise / campaign.goalPaise) * 100)));
}

/** Days left until a campaign's end, counted from a day 'YYYY-MM-DD'; null with no end. */
export function daysLeft(campaign: Pick<CampaignView, 'endsOn'>, today: string): number | null {
  if (!campaign.endsOn) return null;
  const ms = Date.parse(`${campaign.endsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** April to March: '2026-27' for a day in it. */
export function financialYearOf(day: string): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Today in India, 'YYYY-MM-DD'. */
export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** The first letters of a name, for the small mark beside a donor. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** A fresh key for one submission, so a double click is one donation. */
export function freshKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? `web-${c.randomUUID()}` : `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Whether a donation can still be given back from the console. */
export function refundable(donation: Pick<DonationView, 'status'>): boolean {
  return donation.status === 'received';
}
