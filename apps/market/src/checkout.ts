/**
 * What a checkout sends, checked before it leaves this site. The API checks
 * again (S4-MKT-06); this is so a buyer sees "that GSTIN is not valid" under
 * the field instead of a refused order.
 *
 * Prices never travel: a line is a product, a variant and a quantity. The
 * server prices it from the catalogue, so a basket edited in the browser
 * cannot change what anybody pays.
 */
import type { Buyer } from './market-api.ts';
import { PIN_RE } from './delivery.ts';
import { safeFileName, validPrintOptions, type PrintOptions } from './print.ts';

export const GSTIN_RE = /^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PO_RE = /^[A-Za-z0-9][A-Za-z0-9/_.\- ]{2,39}$/;
export const PHONE_RE = /^(?:\+91[ -]?)?[6-9][0-9]{4}[ -]?[0-9]{5}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export const SCHOOL_PAYMENTS = ['escrow-online', 'escrow-neft', 'cod'] as const;
export const PARENT_PAYMENTS = ['upi', 'card', 'netbanking', 'cod'] as const;

export interface CheckoutLine {
  slug: string;
  variantId: string;
  qty: number;
  /** Which seller's offer. Absent: the maker's. */
  sellerSlug?: string | undefined;
  print?: PrintOptions | undefined;
  fileName?: string | undefined;
  /** The uploaded file a print job prints. The API proves it is this buyer's. */
  fileId?: string | undefined;
}

/** How each seller's parcel reaches the buyer. A seller not named delivers. */
export type CheckoutMethods = Record<string, 'delivery' | 'pickup'>;

export interface SchoolCheckout {
  kind: 'school';
  campusId: string;
  contactName: string;
  contactPhone: string;
  poNumber: string;
  gstin: string;
  notes: string;
  payment: (typeof SCHOOL_PAYMENTS)[number];
  asQuote: boolean;
  methods: CheckoutMethods;
  lines: CheckoutLine[];
  idempotencyKey: string;
}

export interface ParentCheckout {
  kind: 'parent';
  childId: string;
  deliverTo: 'school' | 'home';
  contactName: string;
  contactPhone: string;
  address: string;
  pincode: string;
  payment: (typeof PARENT_PAYMENTS)[number];
  methods: CheckoutMethods;
  lines: CheckoutLine[];
  idempotencyKey: string;
}

/** Anyone buying for themselves: no school, no child. An address only if something is delivered. */
export interface ShopperCheckout {
  kind: 'shopper';
  contactName: string;
  contactPhone: string;
  address: string;
  pincode: string;
  /** The GST state code of a delivery. The API requires it; a collected order is taxed where the shop is. */
  state: string;
  payment: (typeof PARENT_PAYMENTS)[number];
  methods: CheckoutMethods;
  lines: CheckoutLine[];
  idempotencyKey: string;
}

/** The states and territories, by GST code, for a delivery's tax. */
export const GST_STATES: readonly (readonly [string, string])[] = [
  ['35', 'Andaman and Nicobar Islands'], ['37', 'Andhra Pradesh'], ['12', 'Arunachal Pradesh'], ['18', 'Assam'], ['10', 'Bihar'], ['04', 'Chandigarh'], ['22', 'Chhattisgarh'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['07', 'Delhi'], ['30', 'Goa'], ['24', 'Gujarat'], ['06', 'Haryana'], ['02', 'Himachal Pradesh'], ['01', 'Jammu and Kashmir'], ['20', 'Jharkhand'], ['29', 'Karnataka'], ['32', 'Kerala'], ['38', 'Ladakh'], ['31', 'Lakshadweep'], ['23', 'Madhya Pradesh'], ['27', 'Maharashtra'], ['14', 'Manipur'], ['17', 'Meghalaya'], ['15', 'Mizoram'], ['13', 'Nagaland'], ['21', 'Odisha'], ['34', 'Puducherry'], ['03', 'Punjab'], ['08', 'Rajasthan'], ['11', 'Sikkim'], ['33', 'Tamil Nadu'], ['36', 'Telangana'], ['16', 'Tripura'], ['09', 'Uttar Pradesh'], ['05', 'Uttarakhand'], ['19', 'West Bengal'],
];

export type CheckoutInput = SchoolCheckout | ParentCheckout | ShopperCheckout;

export type FieldErrors = Partial<Record<string, string>>;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max + 1) : '');

function linesOf(v: unknown, errors: FieldErrors): CheckoutLine[] {
  if (!Array.isArray(v) || v.length === 0) {
    errors['lines'] = 'Your basket is empty.';
    return [];
  }
  if (v.length > 60) {
    errors['lines'] = 'A single order can hold up to 60 lines.';
    return [];
  }
  const out: CheckoutLine[] = [];
  for (const raw of v) {
    const l = raw as Partial<CheckoutLine> | null;
    if (!l || typeof l.slug !== 'string' || !SLUG_RE.test(l.slug) || typeof l.variantId !== 'string' || !ID_RE.test(l.variantId) || !Number.isInteger(l.qty) || (l.qty as number) < 1 || (l.qty as number) > 10_000) {
      errors['lines'] = 'One of the lines in your basket is not valid. Remove it and add it again.';
      return [];
    }
    const sellerSlug = typeof l.sellerSlug === 'string' && SLUG_RE.test(l.sellerSlug) ? l.sellerSlug : undefined;
    if (l.print !== undefined && !validPrintOptions(l.print)) {
      errors['lines'] = 'One of the print jobs in your basket is not valid. Remove it and set it up again.';
      return [];
    }
    out.push({ slug: l.slug, variantId: l.variantId, qty: l.qty as number, sellerSlug, ...(l.print ? { print: l.print, fileName: safeFileName(l.fileName), ...(typeof l.fileId === 'string' && ID_RE.test(l.fileId) ? { fileId: l.fileId } : {}) } : {}) });
  }
  return out;
}

function methodsOf(v: unknown): CheckoutMethods {
  const out: CheckoutMethods = {};
  if (typeof v !== 'object' || v === null) return out;
  for (const [k, m] of Object.entries(v)) if (SLUG_RE.test(k) && (m === 'delivery' || m === 'pickup')) out[k] = m;
  return out;
}

/** The checkout as the buyer filled it, or the fields to fix. */
export function parseCheckout(body: unknown, buyer: Buyer): { ok: true; value: CheckoutInput } | { ok: false; errors: FieldErrors } {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const lines = linesOf(b['lines'], errors);
  const idempotencyKey = str(b['idempotencyKey'], 80);
  if (!ID_RE.test(idempotencyKey) || idempotencyKey.length < 16) errors['idempotencyKey'] = 'missing';
  const contactName = str(b['contactName'], 80);
  if (contactName.length < 2 || contactName.length > 80) errors['contactName'] = 'Enter the name of the person who will receive it.';
  const contactPhone = str(b['contactPhone'], 20);
  if (!PHONE_RE.test(contactPhone)) errors['contactPhone'] = 'Enter a ten-digit Indian mobile number.';
  const methods = methodsOf(b['methods']);
  // A line naming no seller is the maker's, and delivers.
  const allCollected = lines.length > 0 && lines.every((l) => l.sellerSlug && methods[l.sellerSlug] === 'pickup');

  if (buyer.kind === 'shopper') {
    const address = str(b['address'], 200);
    const pincode = str(b['pincode'], 6);
    if (!allCollected) {
      if (address.length < 10 || address.length > 200) errors['address'] = 'Enter the full delivery address.';
      if (!PIN_RE.test(pincode)) errors['pincode'] = 'Enter a six-digit PIN code.';
    }
    const payment = str(b['payment'], 20);
    if (!(PARENT_PAYMENTS as readonly string[]).includes(payment)) errors['payment'] = 'Choose how you will pay.';
    if (Object.keys(errors).length > 0) return { ok: false, errors };
    const state = str(b['state'], 2);
    return { ok: true, value: { kind: 'shopper', contactName, contactPhone, address, pincode, state, payment: payment as ShopperCheckout['payment'], methods, lines, idempotencyKey } };
  }

  if (buyer.kind === 'school') {
    const campusId = str(b['campusId'], 80);
    if (!buyer.campuses.some((c) => c.id === campusId)) errors['campusId'] = 'Choose one of your campuses.';
    const poNumber = str(b['poNumber'], 40);
    if (!PO_RE.test(poNumber)) errors['poNumber'] = 'Enter your purchase order number (3 to 40 letters, digits, / or -).';
    const gstin = str(b['gstin'], 15).toUpperCase();
    if (!GSTIN_RE.test(gstin)) errors['gstin'] = 'That is not a valid GSTIN: 15 characters, like 29AABTG4821K1Z3.';
    const notes = str(b['notes'], 500);
    if (notes.length > 500) errors['notes'] = 'Keep delivery notes under 500 characters.';
    const payment = str(b['payment'], 20);
    if (!(SCHOOL_PAYMENTS as readonly string[]).includes(payment)) errors['payment'] = 'Choose how the school will pay.';
    if (!buyer.canPurchase) errors['permission'] = 'Your role can browse the marketplace but not place orders. Ask your school admin for purchase access.';
    if (Object.keys(errors).length > 0) return { ok: false, errors };
    return {
      ok: true,
      value: { kind: 'school', campusId, contactName, contactPhone, poNumber, gstin, notes, payment: payment as SchoolCheckout['payment'], asQuote: b['asQuote'] === true, methods, lines, idempotencyKey },
    };
  }

  const childId = str(b['childId'], 80);
  if (!buyer.children.some((c) => c.id === childId)) errors['childId'] = 'Choose which child this is for.';
  const deliverTo = b['deliverTo'] === 'home' ? 'home' : b['deliverTo'] === 'school' ? 'school' : null;
  if (!deliverTo) errors['deliverTo'] = 'Choose where to deliver.';
  const address = str(b['address'], 200);
  const pincode = str(b['pincode'], 6);
  if (deliverTo === 'home' && !allCollected) {
    if (address.length < 10 || address.length > 200) errors['address'] = 'Enter the full delivery address.';
    if (!PIN_RE.test(pincode)) errors['pincode'] = 'Enter a six-digit PIN code.';
  }
  const payment = str(b['payment'], 20);
  if (!(PARENT_PAYMENTS as readonly string[]).includes(payment)) errors['payment'] = 'Choose how you will pay.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { kind: 'parent', childId, deliverTo: deliverTo!, contactName, contactPhone, address, pincode, payment: payment as ParentCheckout['payment'], methods, lines, idempotencyKey },
  };
}

export const PAYMENT_LABEL: Record<SchoolCheckout['payment'] | ParentCheckout['payment'], string> = {
  'escrow-online': 'Net banking, held in escrow',
  'escrow-neft': 'NEFT / RTGS against invoice, held in escrow',
  upi: 'UPI',
  card: 'Debit or credit card',
  netbanking: 'Net banking',
  cod: 'Cash: on delivery, or at the shop',
};
