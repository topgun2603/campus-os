/**
 * The arithmetic of a basket: bulk tiers, GST per line, a delivery charge per
 * seller, and the line at which a school's order becomes a quote request.
 *
 * Pure functions on whole paise, so the cart drawer, the checkout and the
 * server that places the order (which never trusts the browser's numbers)
 * compute the same totals, and the tests can prove them.
 *
 * GST follows ADR-0015 and ADR-0022: worked per line on the taxable value,
 * rounded half up to the paisa. A tier price is the taxable unit price; what
 * a buyer is shown is that plus GST.
 */
import type { PriceTier } from './market-api.ts';
import type { PrintOptions } from './print.ts';

// ------------------------------------------------------------------ money

const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const INR2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** ₹1,18,000 for whole rupees, ₹1,180.50 otherwise. */
export function formatINR(paise: number): string {
  if (!Number.isFinite(paise)) return '—';
  const whole = paise % 100 === 0;
  return (whole ? INR : INR2).format(paise / 100);
}

/** 1200 basis points as "12%". */
export const gstLabel = (rateBp: number): string => `${(rateBp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;

/** GST on a taxable value: half up to the paisa (ADR-0015). */
export function gstOf(taxablePaise: number, rateBp: number): number {
  if (taxablePaise <= 0 || rateBp <= 0) return 0;
  return Math.floor((taxablePaise * rateBp + 5000) / 10000);
}

/** One unit as a buyer sees it: the taxable price plus its GST. */
export const withGst = (taxablePaise: number, rateBp: number): number => taxablePaise + gstOf(taxablePaise, rateBp);

/** Off the list price, in whole percent. Zero when a product has no list price above its price. */
export const discountPct = (p: { pricePaise: number; mrpPaise: number | null }): number => (p.mrpPaise && p.mrpPaise > p.pricePaise ? Math.round(((p.mrpPaise - p.pricePaise) / p.mrpPaise) * 100) : 0);

/** The taxable price whose GST-inclusive total is exactly `inclPaise`, or the nearest. */
export function taxableFor(inclPaise: number, rateBp: number): number {
  const guess = Math.round((inclPaise * 10000) / (10000 + rateBp));
  for (const d of [0, -1, 1, -2, 2]) if (withGst(guess + d, rateBp) === inclPaise) return guess + d;
  return guess;
}

// ------------------------------------------------------------------ tiers

/** The tiers in order, smallest quantity first. A product always has a tier from 1. */
export function sortedTiers(tiers: readonly PriceTier[]): PriceTier[] {
  return [...tiers].sort((a, b) => a.minQty - b.minQty);
}

/**
 * The tiers for one size or colour, as the checkout prices them: its own price from
 * the first unit, and a bulk tier only where that is cheaper.
 */
export function tiersForVariant(tiers: readonly PriceTier[], ownUnitPaise: number | null | undefined): PriceTier[] {
  if (ownUnitPaise === null || ownUnitPaise === undefined) return sortedTiers(tiers);
  return sortedTiers(tiers).map((t, i) => ({ ...t, unitPricePaise: i === 0 ? ownUnitPaise : Math.min(t.unitPricePaise, ownUnitPaise) }));
}

/** The tier a quantity falls in: the largest whose minimum it reaches. */
export function tierFor(tiers: readonly PriceTier[], qty: number): PriceTier {
  const sorted = sortedTiers(tiers);
  const first = sorted[0];
  if (!first) throw new Error('A product has no price tier.');
  let hit = first;
  for (const t of sorted) if (qty >= t.minQty) hit = t;
  return hit;
}

/** The next tier up, and how many more units reach it. Null at the top tier. */
export function nextTier(tiers: readonly PriceTier[], qty: number): { tier: PriceTier; more: number } | null {
  const t = sortedTiers(tiers).find((x) => x.minQty > qty);
  return t ? { tier: t, more: t.minQty - qty } : null;
}

/** "Save 12%" against the single-unit price. */
export function tierSavingPct(tiers: readonly PriceTier[], tier: PriceTier): number {
  const base = sortedTiers(tiers)[0]?.unitPricePaise ?? tier.unitPricePaise;
  if (base <= 0 || tier.unitPricePaise >= base) return 0;
  return Math.round(((base - tier.unitPricePaise) / base) * 100);
}

// ------------------------------------------------------------------ lines

export interface Priced {
  tiers: readonly PriceTier[];
  gstRateBp: number;
  /** Over this many units a school asks for a quote instead of buying. Null: never. */
  quoteAboveQty: number | null;
  /** A price set at the counter, GST included (a print job): the tiers then only name the taxable part. */
  inclUnitPaise?: number | undefined;
}

export interface LineMoney {
  qty: number;
  unitPricePaise: number;
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
  /** What the same units cost at the single-unit price, with GST, less the total. */
  savedPaise: number;
  tierMinQty: number;
  needsQuote: boolean;
}

/**
 * A taxable value and its GST carved out of a GST-inclusive total: the
 * taxable part rounds half up to the paisa and GST is the rest, so the two
 * always add up to exactly the total the buyer was shown.
 */
export function splitInclusive(totalPaise: number, rateBp: number): { taxablePaise: number; gstPaise: number } {
  const taxablePaise = rateBp > 0 ? Math.floor((totalPaise * 10000 + (10000 + rateBp) / 2) / (10000 + rateBp)) : totalPaise;
  return { taxablePaise, gstPaise: totalPaise - taxablePaise };
}

/**
 * One line. The price a buyer is shown is the GST-inclusive unit price, so a
 * line is that times the quantity, exactly: 12 at ₹13,900 is ₹1,66,800, never
 * ₹1,66,799.99. Taxable value and GST are derived from the line total.
 */
export function lineMoney(item: Priced, qty: number): LineMoney {
  if (!Number.isInteger(qty) || qty < 1) throw new RangeError('A quantity is a whole number of at least one.');
  const tier = tierFor(item.tiers, qty);
  const unitIncl = item.inclUnitPaise ?? withGst(tier.unitPricePaise, item.gstRateBp);
  const baseIncl = item.inclUnitPaise ?? withGst(sortedTiers(item.tiers)[0]!.unitPricePaise, item.gstRateBp);
  const totalPaise = unitIncl * qty;
  const { taxablePaise, gstPaise } = splitInclusive(totalPaise, item.gstRateBp);
  return {
    qty,
    unitPricePaise: tier.unitPricePaise,
    taxablePaise,
    gstPaise,
    totalPaise,
    savedPaise: Math.max(0, (baseIncl - unitIncl) * qty),
    tierMinQty: tier.minQty,
    needsQuote: item.quoteAboveQty !== null && qty > item.quoteAboveQty,
  };
}

// ------------------------------------------------------------------- cart

/** A line in the basket: enough of the product to draw it without a fetch. */
export interface CartLine extends Priced {
  key: string;
  slug: string;
  variantId: string;
  variantLabel: string | null;
  name: string;
  image: { src: string; alt: string };
  sellerSlug: string;
  sellerName: string;
  /** Sold by a shop rather than the maker: the same notebook from two shops is two lines. */
  fromShop?: boolean | undefined;
  /** False for a seller with no shop to collect from, or one that has switched collection off. */
  canCollect?: boolean | undefined;
  /** "Whitefield, 1.2 km", when the shop is near the buyer. */
  sellerNote?: string | undefined;
  /** A print job's options and its file's name. */
  print?: PrintOptions | undefined;
  fileName?: string | undefined;
  /** The file as uploaded, on the live site. It lasts a day if no order uses it. */
  fileId?: string | undefined;
  minOrderQty: number;
  /** Stock when it was added. The server checks again when the order is placed. */
  maxQty: number;
  qty: number;
}

export const lineKey = (slug: string, variantId: string, sellerSlug?: string): string => `${slug}:${variantId}${sellerSlug ? `:${sellerSlug}` : ''}`;

/** A quantity a line may hold: whole, at least the minimum order, at most what is in stock. */
export function clampQty(qty: number, line: Pick<CartLine, 'minOrderQty' | 'maxQty'>): number {
  const q = Number.isFinite(qty) ? Math.floor(qty) : line.minOrderQty;
  return Math.min(Math.max(q, line.minOrderQty, 1), Math.max(line.maxQty, line.minOrderQty, 1));
}

/** Adds to a line already in the basket, or puts a new one at the top. */
export function addLine(cart: readonly CartLine[], line: Omit<CartLine, 'qty' | 'key'>, qty: number): CartLine[] {
  const key = lineKey(line.slug, line.variantId, line.fromShop || line.print ? line.sellerSlug : undefined);
  const have = cart.find((l) => l.key === key);
  if (have) return cart.map((l) => (l.key === key ? { ...l, qty: clampQty(l.qty + qty, l) } : l));
  return [{ ...line, key, qty: clampQty(qty, line) }, ...cart];
}

export function setQty(cart: readonly CartLine[], key: string, qty: number): CartLine[] {
  return cart.map((l) => (l.key === key ? { ...l, qty: clampQty(qty, l) } : l));
}

export const removeLine = (cart: readonly CartLine[], key: string): CartLine[] => cart.filter((l) => l.key !== key);

export const itemCount = (cart: readonly CartLine[]): number => cart.reduce((n, l) => n + l.qty, 0);

/**
 * Delivery: free from one seller once their share reaches the threshold,
 * otherwise a flat charge, itself a taxable service at 18%. Per seller,
 * because each seller ships their own parcel (ADR-0022: one order per vendor).
 */
/**
 * Whether this storefront runs on the live API rather than its fixture. Live
 * orders have no delivery line yet (the server prices goods and GST only), so
 * the basket must not show a charge the order will not carry.
 */
export const LIVE_ORDERS = process.env['NEXT_PUBLIC_MARKET_LIVE'] === '1';

export const DELIVERY = { freeFromPaise: 99_900, taxablePaise: 12_627, gstRateBp: 1800 } as const;

/** The buyer's platform fee (ADR-0032 rule 7). The server's figure is the one charged; this draws it first. */
export interface FeeTerms {
  rateBp: number;
  gstRateBp: number;
  /** Whether cash orders are taken at all: off until the CA has answered (ADR-0031). */
  cashOpen?: boolean | undefined;
}

/** The sample site's fee, the owner's starting figure. */
export const DEMO_FEE: FeeTerms = { rateBp: 500, gstRateBp: 1800, cashOpen: true };

/** On a seller's goods with their GST, before delivery: the fee floored, its GST half up, as the API and database do. */
export function feeOf(goodsPaise: number, terms: FeeTerms | null): { feePaise: number; feeGstPaise: number } {
  if (!terms) return { feePaise: 0, feeGstPaise: 0 };
  const feePaise = Math.floor((goodsPaise * terms.rateBp) / 10000);
  return { feePaise, feeGstPaise: Math.floor((feePaise * terms.gstRateBp + 5000) / 10000) };
}

/** "5%", "2.5%". */
export const feeLabel = (terms: Pick<FeeTerms, 'rateBp'>): string => `${terms.rateBp / 100}%`;

export interface SellerShare {
  sellerSlug: string;
  sellerName: string;
  lines: (CartLine & { money: LineMoney })[];
  taxablePaise: number;
  gstPaise: number;
  deliveryPaise: number;
  totalPaise: number;
}

export interface CartTotals {
  shares: SellerShare[];
  taxablePaise: number;
  gstPaise: number;
  deliveryPaise: number;
  /** The platform fee and the GST on it, summed over the sellers. In the total. */
  feePaise: number;
  feeGstPaise: number;
  totalPaise: number;
  savedPaise: number;
  items: number;
  /** Any line over its quote threshold: the whole basket goes as a quote request (schools only). */
  needsQuote: boolean;
}

/** How a seller's parcel reaches the buyer. A seller not named delivers. */
export type Methods = Readonly<Record<string, 'delivery' | 'pickup'>>;

/** Cash stops here per seller: cash in hand has no escrow behind it, and the law bars ₹2 lakh and over (ADR-0031). */
export const COD_LIMIT_PAISE = 50_000_00;

/**
 * Why a print job is paid online: the shop opens a buyer's file only once the
 * job is paid (ADR-0032), and cash comes after the printing.
 */
export const PRINT_ONLINE_ONLY = 'Print jobs are paid online, because the shop opens your file only after you pay.';

/** A shop gets a pick-up ready for someone who may never come, so it is paid first (ADR-0031). */
export const PICKUP_ONLINE_ONLY = 'Collecting from a shop is paid online first. To pay in cash, have it delivered.';

/** Every seller's share, with the fee the shop collects on it, is small enough to pay in cash. */
export const cashAllowed = (totals: Pick<CartTotals, 'shares'>, fee: FeeTerms | null = null): boolean =>
  totals.shares.every((s) => {
    const { feePaise, feeGstPaise } = feeOf(fee ? s.taxablePaise + s.gstPaise : 0, fee);
    return s.totalPaise + feePaise + feeGstPaise <= COD_LIMIT_PAISE;
  });

export function cartTotals(cart: readonly CartLine[], methods: Methods = {}, fee: FeeTerms | null = null): CartTotals {
  const bySeller = new Map<string, SellerShare>();
  let savedPaise = 0;
  let needsQuote = false;
  for (const line of cart) {
    const money = lineMoney(line, line.qty);
    savedPaise += money.savedPaise;
    needsQuote ||= money.needsQuote;
    const share = bySeller.get(line.sellerSlug) ?? {
      sellerSlug: line.sellerSlug,
      sellerName: line.sellerName,
      lines: [],
      taxablePaise: 0,
      gstPaise: 0,
      deliveryPaise: 0,
      totalPaise: 0,
    };
    share.lines.push({ ...line, money });
    share.taxablePaise += money.taxablePaise;
    share.gstPaise += money.gstPaise;
    bySeller.set(line.sellerSlug, share);
  }
  const shares = [...bySeller.values()].map((s) => {
    const goods = s.taxablePaise + s.gstPaise;
    const deliveryPaise = LIVE_ORDERS || methods[s.sellerSlug] === 'pickup' || goods >= DELIVERY.freeFromPaise ? 0 : withGst(DELIVERY.taxablePaise, DELIVERY.gstRateBp);
    return { ...s, deliveryPaise, totalPaise: goods + deliveryPaise };
  });
  const sum = (f: (s: SellerShare) => number) => shares.reduce((n, s) => n + f(s), 0);
  const feePaise = sum((s) => feeOf(s.taxablePaise + s.gstPaise, fee).feePaise);
  const feeGstPaise = sum((s) => feeOf(s.taxablePaise + s.gstPaise, fee).feeGstPaise);
  return {
    shares,
    taxablePaise: sum((s) => s.taxablePaise),
    gstPaise: sum((s) => s.gstPaise),
    deliveryPaise: sum((s) => s.deliveryPaise),
    feePaise,
    feeGstPaise,
    totalPaise: sum((s) => s.totalPaise) + feePaise + feeGstPaise,
    savedPaise,
    items: itemCount(cart),
    needsQuote,
  };
}

/** Whether a stored basket is one this site wrote: anything else is dropped, never trusted. */
export function parseStoredCart(raw: string | null): CartLine[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data.filter(
      (l): l is CartLine =>
        typeof l === 'object' &&
        l !== null &&
        typeof l.key === 'string' &&
        typeof l.slug === 'string' &&
        typeof l.variantId === 'string' &&
        typeof l.name === 'string' &&
        Number.isInteger(l.qty) &&
        l.qty > 0 &&
        Array.isArray(l.tiers) &&
        l.tiers.length > 0 &&
        l.tiers.every((t: unknown) => typeof t === 'object' && t !== null && Number.isInteger((t as PriceTier).unitPricePaise) && Number.isInteger((t as PriceTier).minQty)) &&
        Number.isInteger(l.gstRateBp),
    );
  } catch {
    return [];
  }
}
