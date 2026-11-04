/**
 * The vendor portal's data, as the API's /v1/vendor/* reads hand it over
 * (S4-MKT-02, services/api/src/marketplace/marketplace.dto.ts), and every rule
 * the screens draw from it: money in rupees, the KYC checks a seller can make
 * before sending, and the dashboard's sums.
 *
 * Plain functions with no React, so the tests reach every rule on its own.
 */
import type { PrintRates } from './print-job.ts';

/** As the API and the database hold them (0243, META-91). */
export const CATEGORIES = ['uniforms', 'books', 'stationery', 'lab_science', 'sports', 'furniture', 'tech', 'housekeeping'] as const;
export type Category = (typeof CATEGORIES)[number];

export const KYC_STATES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended'] as const;
export type KycState = (typeof KYC_STATES)[number];

export const ORDER_STATUSES = ['pending_payment', 'placed', 'paid', 'accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ESCROW_STATES = ['awaiting_payment', 'held', 'released', 'settled', 'reversed', 'cash'] as const;
export type EscrowState = (typeof ESCROW_STATES)[number];

export const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;

export interface KycEvent {
  from: KycState | null;
  to: KycState;
  reason: string | null;
  byLabel: string;
  at: string;
}

export interface VendorKyc {
  vendorId: string;
  displayName: string;
  legalName: string | null;
  categories: Category[];
  gstin: string | null;
  pan: string | null;
  bankAccountHolder: string | null;
  bankIfsc: string | null;
  bankAccountLast4: string | null;
  linkedAccountRecorded: boolean;
  commissionRateBp: number;
  kycState: KycState;
  stateReason: string | null;
  editable: boolean;
  missingForApproval: string[];
  history: KycEvent[];
}

export interface OrderLine {
  skuCode: string;
  description: string;
  hsn: string;
  quantity: number;
  unitPricePaise: number;
  taxablePaise: number;
  gstRateBp: number;
  gstPaise: number;
  totalPaise: number;
  /** A print job: the file and what to print from it. */
  print?: { fileId: string | null; fileName: string | null; filePages: number | null; label: string; job: Record<string, unknown> } | null;
}

export interface ShipTo {
  name: string;
  phone: string;
  address: string;
  pincode: string;
}

export interface VendorOrder {
  id: string;
  schoolId: string;
  schoolName: string | null;
  status: OrderStatus;
  fulfilment?: 'delivery' | 'pickup';
  /** Paid to the seller in hand: nothing is held for anyone (ADR-0031). */
  cash?: boolean;
  /** On a cash order, what to take from the buyer, with the platform fee in it. */
  collectPaise?: number;
  placedAt?: string;
  readyAt?: string | null;
  collectedAt?: string | null;
  shipTo: ShipTo;
  supplyType: 'intra_state' | 'inter_state';
  placeOfSupplyStateCode: string;
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
  platformLegPaise: number;
  vendorLegPaise: number;
  escrowState: EscrowState;
  lines: OrderLine[];
  paidAt: string | null;
  acceptedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface VendorSku {
  id: string;
  skuCode: string;
  name: string;
  category: Category;
  variant: string | null;
  hsn: string;
  gstRateBp: number;
  unitPricePaise: number;
  unitTotalPaise: number;
  state: 'active' | 'retired';
  updatedAt: string;
  /** Not on an order's copy of a SKU; always there from the catalogue (S4-MKT-05). */
  description?: string | null;
  specifications?: SkuSpecification[];
  stock?: number;
  totalStock?: number;
  images?: SkuImage[];
  variants?: SkuVariant[];
  tiers?: SkuPriceTier[];
}

export interface SkuSpecification {
  name: string;
  value: string;
}

export interface SkuImage {
  id: string;
  position: number;
  cover: boolean;
  altText: string;
  contentType: string;
  width: number;
  height: number;
  path: string;
}

export interface SkuVariant {
  id: string;
  size: string | null;
  colour: string | null;
  stock: number;
  unitPricePaise: number | null;
  effectiveUnitPricePaise: number;
  unitTotalPaise: number;
  position: number;
}

export interface SkuPriceTier {
  minQuantity: number;
  unitPricePaise: number;
  unitTotalPaise: number;
}

export interface PayoutBucket {
  escrowState: EscrowState;
  orders: number;
  vendorLegPaise: number;
  platformLegPaise: number;
}

export interface BankChange {
  id: string;
  vendorId: string;
  vendorName: string;
  bankAccountHolder: string;
  bankIfsc: string;
  bankAccountLast4: string;
  state: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'replaced' | 'expired';
  proposedByLabel: string;
  proposedAt: string;
  expiresAt: string;
  routeRecordedByLabel: string | null;
  decidedByLabel: string | null;
  decidedAt: string | null;
  reason: string | null;
}

export interface VendorPayouts {
  account: { bankAccountHolder: string | null; bankIfsc: string | null; bankAccountLast4: string | null; linkedAccountRecorded: boolean };
  pendingBankChange: BankChange | null;
  totals: PayoutBucket[];
  schools: { schoolId: string; schoolName: string | null; buckets: PayoutBucket[] }[];
}

// ------------------------------------------------------------------ money

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** 12345678 paise as "₹1,23,456.78": Indian grouping, always two places. */
export const rupees = (paise: number): string => inr.format(paise / 100);

/** As `rupees`, rounded to the rupee, for a stat or an axis. */
export const rupeesWhole = (paise: number): string => inrWhole.format(Math.round(paise / 100));

/** A large sum, short: ₹4.2K, ₹3.1L, ₹1.2Cr - the way an Indian ledger says it. */
export function rupeesShort(paise: number): string {
  const r = paise / 100;
  const abs = Math.abs(r);
  const fmt = (n: number, unit: string) => `₹${(Math.round(n * 10) / 10).toLocaleString('en-IN')}${unit}`;
  if (abs >= 1e7) return fmt(r / 1e7, 'Cr');
  if (abs >= 1e5) return fmt(r / 1e5, 'L');
  if (abs >= 1e3) return fmt(r / 1e3, 'K');
  return `₹${Math.round(r).toLocaleString('en-IN')}`;
}

/** "₹1,234.50" typed into a form as paise, or null when it is not a price. */
export function parseRupees(input: string): number | null {
  const clean = input.replace(/[₹,\s]/g, '');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole = '0', fraction = ''] = clean.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return paise >= 1 && paise <= 10_000_000 ? paise : null;
}

/** GST on a price, rounded half up to the paisa, as the API rounds it. */
export const gstOn = (paise: number, rateBp: number): number => Math.floor((paise * rateBp + 5000) / 10000);

export const percent = (bp: number): string => `${(bp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;

// ------------------------------------------------------------------- KYC

const GSTIN = /^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^[0-9]{9,18}$/;

export const isGstin = (v: string): boolean => GSTIN.test(v);
export const isPan = (v: string): boolean => PAN.test(v);
export const isIfsc = (v: string): boolean => IFSC.test(v);
export const isAccountNumber = (v: string): boolean => ACCOUNT.test(v);

/** Characters 3-12 of a GSTIN are the holder's PAN: the API refuses a pair that disagree. */
export const gstinCarriesPan = (gstin: string, pan: string): boolean => gstin.slice(2, 12) === pan;

/** The PAN a GSTIN carries, to fill the PAN field for the seller. */
export const panFromGstin = (gstin: string): string | null => (isGstin(gstin) ? gstin.slice(2, 12) : null);

/** GST state codes, for "Registered in Karnataka" under the GSTIN. */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export const stateOfGstin = (gstin: string): string | null => GST_STATES[gstin.slice(0, 2)] ?? null;

/** Upper case with spaces gone, as a GSTIN, PAN or IFSC is typed. */
export const upper = (v: string): string => v.replace(/\s+/g, '').toUpperCase();

export interface KycDraft {
  legalName: string;
  categories: Category[];
  gstin: string;
  pan: string;
  bankAccountHolder: string;
  bankIfsc: string;
  bankAccountNumber: string;
  confirmAccountNumber: string;
}

export type KycField = keyof KycDraft;
export type KycProblem =
  | 'required'
  | 'gstin'
  | 'pan'
  | 'panMismatch'
  | 'ifsc'
  | 'account'
  | 'accountMismatch'
  | 'categories';

export type KycStep = 'business' | 'tax' | 'bank' | 'review';
export const KYC_STEPS: readonly KycStep[] = ['business', 'tax', 'bank', 'review'];

/** The draft for a KYC as it stands: what is on file, and the account number never (it is not kept). */
export function draftFrom(kyc: VendorKyc): KycDraft {
  return {
    legalName: kyc.legalName ?? '',
    categories: kyc.categories,
    gstin: kyc.gstin ?? '',
    pan: kyc.pan ?? '',
    bankAccountHolder: kyc.bankAccountHolder ?? '',
    bankIfsc: kyc.bankIfsc ?? '',
    bankAccountNumber: '',
    confirmAccountNumber: '',
  };
}

/**
 * What is wrong with one step of the draft, field by field. The bank number
 * may be left blank when one is already on file (`hasAccount`): only its last
 * four digits are kept, so it is asked for again only to change it.
 */
export function checkStep(step: KycStep, d: KycDraft, hasAccount: boolean): Partial<Record<KycField, KycProblem>> {
  const out: Partial<Record<KycField, KycProblem>> = {};
  if (step === 'business' || step === 'review') {
    if (!d.legalName.trim()) out.legalName = 'required';
    if (d.categories.length === 0) out.categories = 'categories';
  }
  if (step === 'tax' || step === 'review') {
    if (!d.gstin) out.gstin = 'required';
    else if (!isGstin(d.gstin)) out.gstin = 'gstin';
    if (!d.pan) out.pan = 'required';
    else if (!isPan(d.pan)) out.pan = 'pan';
    else if (isGstin(d.gstin) && !gstinCarriesPan(d.gstin, d.pan)) out.pan = 'panMismatch';
  }
  if (step === 'bank' || step === 'review') {
    if (!d.bankAccountHolder.trim()) out.bankAccountHolder = 'required';
    if (!d.bankIfsc) out.bankIfsc = 'required';
    else if (!isIfsc(d.bankIfsc)) out.bankIfsc = 'ifsc';
    if (!d.bankAccountNumber && !hasAccount) out.bankAccountNumber = 'required';
    else if (d.bankAccountNumber && !isAccountNumber(d.bankAccountNumber)) out.bankAccountNumber = 'account';
    else if (d.bankAccountNumber && d.bankAccountNumber !== d.confirmAccountNumber) out.confirmAccountNumber = 'accountMismatch';
  }
  return out;
}

/** The PUT body for a draft: only what the API takes, the account only when typed. */
export function kycInput(d: KycDraft): Record<string, unknown> {
  return {
    legalName: d.legalName.trim() || null,
    categories: d.categories,
    gstin: d.gstin || null,
    pan: d.pan || null,
    bankAccountHolder: d.bankAccountHolder.trim() || null,
    bankIfsc: d.bankIfsc || null,
    ...(d.bankAccountNumber ? { bankAccountNumber: d.bankAccountNumber } : {}),
  };
}

/** How far a KYC is, 0-100, for the onboarding ring: the four steps and the review. */
export function kycProgress(kyc: VendorKyc): number {
  if (kyc.kycState === 'approved') return 100;
  const d = draftFrom(kyc);
  const has = kyc.bankAccountLast4 !== null;
  const done = (['business', 'tax', 'bank'] as const).filter((s) => Object.keys(checkStep(s, d, has)).length === 0).length;
  const base = Math.round((done / 3) * 60);
  if (kyc.kycState === 'submitted') return 75;
  if (kyc.kycState === 'under_review') return 90;
  return base;
}

/** The timeline's stages, in order. A rejection replaces "Approved" as the last. */
export type Stage = 'draft' | 'submitted' | 'under_review' | 'decided';

export interface TimelineStep {
  stage: Stage;
  state: 'done' | 'current' | 'upcoming' | 'failed';
  at: string | null;
  by: string | null;
  reason: string | null;
  outcome: KycState | null;
}

/**
 * The status timeline for a KYC: draft, submitted, in review, and approved or
 * rejected with the reason - each with when it happened and who did it, from
 * the vendor's own history. A withdrawn submission starts the story again.
 */
export function timeline(kyc: VendorKyc): TimelineStep[] {
  const last = (to: KycState) => [...kyc.history].reverse().find((e) => e.to === to) ?? null;
  const s = kyc.kycState;
  const order: Record<KycState, number> = { draft: 0, submitted: 1, under_review: 2, approved: 3, rejected: 3, suspended: 3 };
  const at = order[s];
  const step = (stage: Stage, i: number, event: KycEvent | null): TimelineStep => ({
    stage,
    state: i < at ? 'done' : i === at ? (i === 3 ? (s === 'approved' ? 'done' : 'failed') : 'current') : 'upcoming',
    at: i <= at ? (event?.at ?? null) : null,
    by: i <= at ? (event?.byLabel ?? null) : null,
    reason: i === 3 && s !== 'approved' ? (kyc.stateReason ?? event?.reason ?? null) : null,
    outcome: i === 3 && at === 3 ? s : null,
  });
  const created = kyc.history[0] ?? null;
  return [
    step('draft', 0, s === 'draft' ? (last('draft') ?? created) : created),
    step('submitted', 1, last('submitted')),
    step('under_review', 2, last('under_review')),
    step('decided', 3, at === 3 ? last(s) : null),
  ];
}

// ---------------------------------------------------------------- orders

export type OrderMoveTo = 'accepted' | 'shipped' | 'delivered' | 'ready_for_pickup' | 'collected';

/** The one move an order is waiting for from its vendor, if any. Collecting goes through the buyer's code. */
export function nextMove(o: Pick<VendorOrder, 'status' | 'fulfilment'>): OrderMoveTo | null {
  switch (o.status) {
    case 'placed':
    case 'paid':
      return 'accepted';
    case 'accepted':
      return o.fulfilment === 'pickup' ? 'ready_for_pickup' : 'shipped';
    case 'shipped':
      return 'delivered';
    case 'ready_for_pickup':
      return 'collected';
    default:
      return null;
  }
}

/** A cash order can be called off until it is handed over; one paid online is refunded instead. */
export const canCallOff = (o: Pick<VendorOrder, 'status' | 'cash'>): boolean => o.cash === true && ['placed', 'accepted', 'shipped', 'ready_for_pickup'].includes(o.status);

/** An order that waits on the vendor: to accept, or to send or set aside. A ready one waits on the buyer. */
export const needsAction = (o: VendorOrder): boolean => o.status === 'placed' || o.status === 'paid' || o.status === 'accepted';

/** When an order was sold: a cash order is never "paid" here, so it counts from when it was placed. */
export const soldAt = (o: Pick<VendorOrder, 'paidAt' | 'placedAt'>): string | null => o.paidAt ?? o.placedAt ?? null;

/** Orders a shop hands over at its counter, oldest waiting first. */
export const counterOrders = (orders: readonly VendorOrder[]): VendorOrder[] =>
  orders.filter((o) => o.fulfilment === 'pickup' && ['placed', 'paid', 'accepted', 'ready_for_pickup'].includes(o.status)).sort((a, b) => (soldAt(a) ?? '').localeCompare(soldAt(b) ?? ''));

// ------------------------------------------------------------------ what a seller pays

export interface SellerCharge {
  id: string;
  month: string;
  kind: 'subscription' | 'commission' | 'waived';
  salesPaise: number;
  thresholdPaise: number;
  commissionDuePaise: number;
  commissionTakenPaise: number;
  basePaise: number;
  baseGstPaise: number;
  cashFeePaise: number;
  totalPaise: number;
  dueOn: string;
  hiddenAfter: string;
  state: 'due' | 'paid' | 'nil';
  overdue: boolean;
  hidden: boolean;
  paidAt: string | null;
  paidHow: string | null;
  paidReference: string | null;
}

export interface VendorPlan {
  month: string;
  salesThisMonthPaise: number;
  thresholdPaise: number;
  subscriptionPaise: number;
  rateBp: number;
  gstRateBp: number;
  waivedThisMonth: boolean;
  charges: SellerCharge[];
  hidden: boolean;
  owedPaise: number;
}

/** "2026-11-01" as "November 2026". */
export const monthLabel = (month: string): string => new Date(`${month}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** What a charge is for, in a line. */
export function chargeLabel(c: Pick<SellerCharge, 'kind' | 'cashFeePaise'>): string {
  const base = c.kind === 'commission' ? 'Commission' : c.kind === 'waived' ? 'Subscription waived' : 'Monthly subscription';
  return c.cashFeePaise > 0 ? `${base}, and platform fees you collected in cash` : base;
}

/** Where this month stands against the line, in words for the owner. */
export function planStanding(p: Pick<VendorPlan, 'salesThisMonthPaise' | 'thresholdPaise' | 'subscriptionPaise' | 'rateBp'>): { over: boolean; percent: number; words: string } {
  const over = p.salesThisMonthPaise > p.thresholdPaise;
  const share = p.thresholdPaise > 0 ? (p.salesThisMonthPaise / p.thresholdPaise) * 100 : 100;
  return {
    over,
    percent: Math.min(100, Math.round(share)),
    words: over
      ? `You are above ${rupeesWhole(p.thresholdPaise)}, so this month is ${percent(p.rateBp)} commission and no subscription.`
      : `${rupeesWhole(p.thresholdPaise - p.salesThisMonthPaise)} more this month before ${percent(p.rateBp)} commission replaces the ${rupeesWhole(p.subscriptionPaise)} subscription.`,
  };
}

// ------------------------------------------------------------------ the shop

export const SHOP_KINDS = ['xerox', 'stationery', 'uniforms', 'books', 'sports', 'maker'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

export interface VendorShop {
  kind: ShopKind | null;
  address: string | null;
  area: string | null;
  city: string | null;
  pin: string | null;
  lat: number | null;
  lng: number | null;
  opensMin: number;
  closesMin: number;
  closedOn: number | null;
  readyMinutes: number;
  offersDelivery: boolean;
  offersPickup: boolean;
  offersCod: boolean;
  /** A xerox shop's rate card. Null: it takes no print jobs. */
  printRates?: PrintRates | null;
}

/** 540 as "09:00", which is what a time input reads and writes. */
export const minutesToClock = (m: number): string => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function clockToMinutes(clock: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export type ShopField = 'kind' | 'address' | 'area' | 'city' | 'pin' | 'place' | 'closesMin';

/** What stops a shop being saved, in words for the owner. The API checks all of this again. */
export function checkShop(s: VendorShop): Partial<Record<ShopField, string>> {
  const errors: Partial<Record<ShopField, string>> = {};
  if (!s.kind) errors.kind = 'Choose what kind of shop this is.';
  if ((s.address ?? '').trim().length < 5) errors.address = 'Enter the shop’s address: door number and street.';
  if ((s.area ?? '').trim().length < 2) errors.area = 'Enter the area, like Whitefield.';
  if ((s.city ?? '').trim().length < 2) errors.city = 'Enter the city.';
  if (!/^[1-9][0-9]{5}$/.test(s.pin ?? '')) errors.pin = 'Enter the six-digit PIN code.';
  if (s.lat === null || s.lng === null) errors.place = 'Put the pin on your shop, so buyers can find it.';
  else if (s.lat < 6 || s.lat > 38 || s.lng < 68 || s.lng > 98) errors.place = 'That pin is not in India. Move it to your shop.';
  if (s.opensMin >= s.closesMin) errors.closesMin = 'Closing time has to be after opening time.';
  return errors;
}

export const units = (o: VendorOrder): number => o.lines.reduce((n, l) => n + l.quantity, 0);

/** The short reference a seller reads off a packing slip: the order id's last eight, upper case. */
export const orderRef = (id: string): string => `#${id.replace(/-/g, '').slice(-8).toUpperCase()}`;

// ------------------------------------------------------------- dashboard

export interface DayRange {
  from: string;
  to: string;
}

export const toDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const dayOf = (iso: string): string => toDay(new Date(iso));

/** A period's first and last day, ending today: the dashboard's 7, 30 and 90 days. */
export function lastDays(n: number, now = new Date()): DayRange {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1));
  return { from: toDay(from), to: toDay(now) };
}

export const inRange = (iso: string | null, r: DayRange): boolean => {
  if (!iso) return false;
  const d = dayOf(iso);
  return d >= r.from && d <= r.to;
};

export interface DashboardStats {
  toAct: number;
  toAccept: number;
  toShip: number;
  salesPaise: number;
  earnedPaise: number;
  orders: number;
  heldPaise: number;
  releasedPaise: number;
  settledPaise: number;
  reversedPaise: number;
}

const LIVE: readonly OrderStatus[] = ['placed', 'paid', 'accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected'];

/**
 * The dashboard's numbers for a period: what waits on the seller now (always
 * now, whatever the period), and what was sold and earned in it. Escrow is
 * the payouts read's own buckets, across every school.
 */
export function dashboardStats(orders: VendorOrder[], range: DayRange, payouts: VendorPayouts | null): DashboardStats {
  const inPeriod = orders.filter((o) => LIVE.includes(o.status) && inRange(soldAt(o), range));
  const bucket = (s: EscrowState) => payouts?.totals.find((b) => b.escrowState === s)?.vendorLegPaise ?? 0;
  return {
    toAct: orders.filter(needsAction).length,
    toAccept: orders.filter((o) => o.status === 'paid' || o.status === 'placed').length,
    toShip: orders.filter((o) => o.status === 'accepted').length,
    salesPaise: inPeriod.reduce((n, o) => n + o.totalPaise, 0),
    earnedPaise: inPeriod.reduce((n, o) => n + o.vendorLegPaise, 0),
    orders: inPeriod.length,
    heldPaise: bucket('held'),
    releasedPaise: bucket('released'),
    settledPaise: bucket('settled'),
    reversedPaise: bucket('reversed'),
  };
}

export interface SeriesPoint {
  day: string;
  label: string;
  salesPaise: number;
  orders: number;
}

/**
 * Sales per day across a range, every day present (a day with nothing sold
 * is a zero, not a gap). Ranges past 45 days are summed per week, so a
 * quarter reads as thirteen bars rather than ninety slivers.
 */
export function salesSeries(orders: VendorOrder[], range: DayRange): SeriesPoint[] {
  const [fy, fm, fd] = range.from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = range.to.split('-').map(Number) as [number, number, number];
  const start = new Date(fy, fm - 1, fd);
  const end = new Date(ty, tm - 1, td);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const weekly = days > 45;
  const points: SeriesPoint[] = [];
  const index = new Map<string, SeriesPoint>();
  for (let i = 0; i < days; i += weekly ? 7 : 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const p: SeriesPoint = { day: toDay(d), label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), salesPaise: 0, orders: 0 };
    points.push(p);
    index.set(p.day, p);
  }
  for (const o of orders) {
    if (!LIVE.includes(o.status) || !inRange(soldAt(o), range)) continue;
    const d = new Date(o.paidAt!);
    let key = toDay(d);
    if (weekly) {
      const offset = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - start.getTime()) / 86_400_000);
      const s = new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.floor(offset / 7) * 7);
      key = toDay(s);
    }
    const p = index.get(key);
    if (p) {
      p.salesPaise += o.totalPaise;
      p.orders += 1;
    }
  }
  return points;
}

export interface SchoolShare {
  schoolId: string;
  name: string;
  salesPaise: number;
  orders: number;
}

/** The schools that bought most in a range, biggest first. */
export function topSchools(orders: VendorOrder[], range: DayRange, limit = 5): SchoolShare[] {
  const by = new Map<string, SchoolShare>();
  for (const o of orders) {
    if (!LIVE.includes(o.status) || !inRange(soldAt(o), range)) continue;
    const s = by.get(o.schoolId) ?? { schoolId: o.schoolId, name: o.schoolName ?? 'A school', salesPaise: 0, orders: 0 };
    s.salesPaise += o.totalPaise;
    s.orders += 1;
    by.set(o.schoolId, s);
  }
  return [...by.values()].sort((a, b) => b.salesPaise - a.salesPaise).slice(0, limit);
}

/** The change from the period before, as a whole percent; null when there was nothing to compare with. */
export function change(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** The period of the same length just before a range. */
export function previousRange(r: DayRange): DayRange {
  const [fy, fm, fd] = r.from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = r.to.split('-').map(Number) as [number, number, number];
  const days = Math.round((new Date(ty, tm - 1, td).getTime() - new Date(fy, fm - 1, fd).getTime()) / 86_400_000) + 1;
  const end = new Date(fy, fm - 1, fd - 1);
  const start = new Date(fy, fm - 1, fd - days);
  return { from: toDay(start), to: toDay(end) };
}

/** "Good morning" by the hour, in the seller's own clock. */
export function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
