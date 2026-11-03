/**
 * The demo catalogue, built from the seeds into the exact shapes the API will
 * serve (MARKET_DEMO=1 only). Deterministic: the same seed draws the same
 * page every time, so screenshots and tests agree.
 */
import type { Buyer, Category, Order, OrderLine, OrderPart, Product, ProductBadge, ProductSummary, Seller, SellerRef, StockState, Variant } from '../market-api.ts';
import { DELIVERY, lineMoney, withGst } from '../cart.ts';
import { EDITORIAL, PHOTOS } from './photos.ts';
import { PRODUCTS, type ProductSeed } from './products.ts';
import { SELLERS } from './sellers.ts';

const DAY = 86_400_000;

const initials = (name: string): string =>
  name
    .replace(/&/g, ' ')
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('');

const sellerRefs = new Map<string, SellerRef>(
  SELLERS.map((s) => [s.slug, { slug: s.slug, name: s.name, city: s.city, state: s.state, rating: s.rating, verified: true, initials: initials(s.name), palette: s.palette }]),
);

function refOf(slug: string): SellerRef {
  const r = sellerRefs.get(slug);
  if (!r) throw new Error(`The fixture names a seller that does not exist: ${slug}`);
  return r;
}

export function fixtureSellers(): Omit<Seller, 'products'>[] {
  return SELLERS.map((s) => {
    const photo = PHOTOS[s.bannerFrom]?.[0];
    return {
      ...refOf(s.slug),
      legalName: s.legalName,
      gstinMasked: `XXXXXXXXXXX${s.gstinLast4}`,
      since: s.since,
      tagline: s.tagline,
      about: s.about,
      categories: s.categories,
      reviews: s.reviews,
      ordersServed: s.ordersServed,
      onTimePct: s.onTimePct,
      responseHours: s.responseHours,
      banner: photo ? { src: photo.src, alt: photo.alt } : { src: EDITORIAL['hero']!.src, alt: EDITORIAL['hero']!.alt },
    };
  });
}

/** Every combination of the axes, each with a stock drawn from the product's total. */
function variantsOf(seed: ProductSeed): Variant[] {
  const axes = seed.axes ?? [];
  let combos: Record<string, string>[] = [{}];
  for (const axis of axes) {
    combos = combos.flatMap((c) => axis.values.map((v) => ({ ...c, [axis.name]: typeof v === 'string' ? v : v[0] })));
  }
  return combos.map((options, i) => {
    // A spread that is not uniform: some sizes run low, one runs out on a big range.
    const share = combos.length === 1 ? seed.stock : Math.round((seed.stock / combos.length) * (0.4 + ((i * 37) % 11) / 8));
    const stock = seed.stock > 0 && combos.length > 6 && i % 9 === 7 ? 0 : share;
    const code = Object.values(options)
      .map((v) => v.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase())
      .join('-');
    return { id: `${seed.slug}-${i + 1}`, sku: `${seed.slug.toUpperCase().slice(0, 10)}${code ? `-${code}` : ''}`, options, stock };
  });
}

/** The taxable price whose GST-inclusive total is exactly `inclPaise`, or the nearest. */
export function taxableFor(inclPaise: number, rateBp: number): number {
  const guess = Math.round((inclPaise * 10000) / (10000 + rateBp));
  for (const d of [0, -1, 1, -2, 2]) if (withGst(guess + d, rateBp) === inclPaise) return guess + d;
  return guess;
}

const stockOf = (total: number): StockState => (total <= 0 ? 'out' : total < 25 ? 'low' : 'in_stock');

let cache: { at: number; list: Product[] } | null = null;

export function fixtureProducts(now: number): Product[] {
  const day = Math.floor(now / DAY);
  if (cache && cache.at === day) return cache.list;
  const list = PRODUCTS.map((seed, i): Product => {
    const photos = PHOTOS[seed.slug] ?? [];
    const variants = variantsOf(seed);
    const total = variants.reduce((n, v) => n + v.stock, 0);
    // Seeds are priced as a buyer sees them, with GST, in whole rupees; the
    // taxable price is the one that lands exactly there once GST is added.
    const tiers = seed.tiers.map(([minQty, rupees]) => ({ minQty, unitPricePaise: taxableFor(rupees * 100, seed.gst * 100) }));
    const audiences = seed.aud === 's' ? (['school'] as const) : seed.aud === 'p' ? (['parent'] as const) : (['school', 'parent'] as const);
    const badges: ProductBadge[] = [];
    if (seed.bestseller) badges.push('bestseller');
    if (seed.age <= 21) badges.push('new');
    if (tiers.length > 1) badges.push('bulk');
    if (seed.aud !== 's') badges.push('school-store');
    const lastTier = tiers[tiers.length - 1]!;
    return {
      id: `prd_${String(i + 1).padStart(3, '0')}`,
      slug: seed.slug,
      name: seed.name,
      category: seed.cat,
      seller: refOf(seed.seller),
      images: photos.map((p) => ({ src: p.src, alt: p.alt })),
      pricePaise: tiers[0]!.unitPricePaise,
      bulkPricePaise: tiers.length > 1 ? lastTier.unitPricePaise : null,
      mrpPaise: seed.mrp ? taxableFor(seed.mrp * 100, seed.gst * 100) : null,
      gstRateBp: seed.gst * 100,
      rating: seed.rating,
      reviewCount: seed.reviews,
      badges,
      stock: stockOf(total),
      audiences: [...audiences],
      minOrderQty: seed.moq ?? 1,
      unit: seed.unit ?? 'per unit',
      createdAt: new Date((day - seed.age) * DAY).toISOString(),
      sold: seed.sold,
      tagline: seed.tagline,
      description: seed.desc,
      highlights: seed.hi,
      specs: [...seed.specs.map(([label, value]) => ({ label, value })), { label: 'HSN', value: seed.hsn }, { label: 'GST', value: `${seed.gst}%` }],
      inTheBox: seed.box,
      axes: (seed.axes ?? []).map((a) => ({ name: a.name, values: a.values.map((v) => (typeof v === 'string' ? { value: v } : { value: v[0], swatch: v[1] })) })),
      variants,
      tiers,
      hsn: seed.hsn,
      quoteAboveQty: seed.quote ?? null,
      dispatchDays: seed.dispatch ?? 2,
      shipsFromPin: SELLERS.find((s) => s.slug === seed.seller)!.pin,
      warranty: seed.warranty ?? null,
      returns: seed.cat === 'books' || seed.cat === 'housekeeping' ? 'Replacement within 7 days if damaged in transit' : 'Free returns within 10 days of delivery',
    };
  });
  cache = { at: day, list };
  return list;
}

/** A product as a card draws it. */
export function toSummary(p: Product | ProductSummary): ProductSummary {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category,
    seller: p.seller,
    images: p.images.slice(0, 2),
    pricePaise: p.pricePaise,
    bulkPricePaise: p.bulkPricePaise,
    mrpPaise: p.mrpPaise,
    gstRateBp: p.gstRateBp,
    rating: p.rating,
    reviewCount: p.reviewCount,
    badges: p.badges,
    stock: p.stock,
    audiences: p.audiences,
    minOrderQty: p.minOrderQty,
    unit: p.unit,
    createdAt: p.createdAt,
    sold: p.sold,
  };
}

// ------------------------------------------------------------------ buyers

const CAMPUSES = [
  { id: 'cmp_main', name: 'Greenfield Public School, Whitefield', address: 'Survey 42, ITPL Main Road, Whitefield', city: 'Bengaluru', pin: '560066', stateCode: '29' },
  { id: 'cmp_north', name: 'Greenfield Public School, Hebbal', address: '14 Bellary Road, Hebbal', city: 'Bengaluru', pin: '560024', stateCode: '29' },
  { id: 'cmp_mys', name: 'Greenfield Public School, Mysuru', address: '7 Hunsur Road, Bogadi', city: 'Mysuru', pin: '570026', stateCode: '29' },
];

export function fixtureBuyer(kind: Buyer['kind']): Buyer {
  if (kind === 'school') {
    return {
      kind: 'school',
      name: 'Anita Rao',
      role: 'Purchase officer',
      email: 'purchase@greenfield.example',
      school: { name: 'Greenfield Public School', legalName: 'Greenfield Educational Trust', gstin: '29AABTG4821K1Z3', stateCode: '29' },
      campuses: CAMPUSES,
      canPurchase: true,
    };
  }
  return {
    kind: 'parent',
    name: 'Rahul Menon',
    phone: '+91 98450 12345',
    school: { name: 'Greenfield Public School', slug: 'greenfield' },
    campuses: CAMPUSES.slice(0, 1),
    children: [
      { id: 'stu_aarav', name: 'Aarav Menon', className: 'Class 6 B', campusId: 'cmp_main' },
      { id: 'stu_diya', name: 'Diya Menon', className: 'Class 2 A', campusId: 'cmp_main' },
    ],
  };
}

// ------------------------------------------------------------------ orders

/** Builds an order from product slugs and quantities, with the same arithmetic checkout uses. */
export function buildOrder(input: {
  id: string;
  number: string;
  buyer: Buyer;
  placedAt: string;
  isQuote: boolean;
  poNumber: string | null;
  forChild: Order['forChild'];
  shipTo: Order['shipTo'];
  lines: { slug: string; variantId: string; qty: number }[];
  paymentMethod: string;
  status?: Order['status'];
  now: number;
}): Order | { error: string } {
  const products = new Map(fixtureProducts(input.now).map((p) => [p.slug, p]));
  const bySeller = new Map<string, { seller: SellerRef; lines: OrderLine[] }>();
  for (const l of input.lines) {
    const p = products.get(l.slug);
    if (!p) return { error: `unknown:${l.slug}` };
    const audience = input.buyer.kind;
    if (!p.audiences.includes(audience)) return { error: `not-offered:${l.slug}` };
    const v = p.variants.find((x) => x.id === l.variantId);
    if (!v) return { error: `unknown-variant:${l.variantId}` };
    if (!Number.isInteger(l.qty) || l.qty < p.minOrderQty || l.qty > 10_000) return { error: `quantity:${l.slug}` };
    if (!input.isQuote && l.qty > v.stock) return { error: `stock:${l.slug}` };
    // The same arithmetic as the basket: the GST-inclusive unit price times the quantity.
    const money = lineMoney({ tiers: p.tiers, gstRateBp: p.gstRateBp, quoteAboveQty: null }, l.qty);
    const label = Object.values(v.options).join(' · ') || null;
    const entry = bySeller.get(p.seller.slug) ?? { seller: p.seller, lines: [] };
    entry.lines.push({
      slug: p.slug,
      skuCode: v.sku,
      description: p.name,
      variantLabel: label,
      hsn: p.hsn,
      image: p.images[0] ?? { src: EDITORIAL['hero']!.src, alt: '' },
      quantity: l.qty,
      unitPricePaise: money.unitPricePaise,
      taxablePaise: money.taxablePaise,
      gstRateBp: p.gstRateBp,
      gstPaise: money.gstPaise,
      totalPaise: money.totalPaise,
    });
    bySeller.set(p.seller.slug, entry);
  }
  if (bySeller.size === 0) return { error: 'empty' };
  const sellers = new Map(SELLERS.map((s) => [s.slug, s]));
  const buyerState = input.buyer.kind === 'school' ? input.buyer.school.stateCode : '29';
  const status = input.status ?? (input.isQuote ? 'quote_requested' : 'paid');
  const parts: OrderPart[] = [...bySeller.values()].map((e, i) => {
    const taxablePaise = e.lines.reduce((n, l) => n + l.taxablePaise, 0);
    const gstPaise = e.lines.reduce((n, l) => n + l.gstPaise, 0);
    const goods = taxablePaise + gstPaise;
    const deliveryPaise = input.isQuote || goods >= DELIVERY.freeFromPaise ? 0 : withGst(DELIVERY.taxablePaise, DELIVERY.gstRateBp);
    const seed = sellers.get(e.seller.slug)!;
    const sellerState = { Haryana: '06', Maharashtra: '27', Punjab: '03', 'Uttar Pradesh': '09', Karnataka: '29', 'Tamil Nadu': '33', Delhi: '07', Telangana: '36', Gujarat: '24' }[seed.state] ?? '00';
    return {
      id: `${input.id}-${i + 1}`,
      seller: e.seller,
      supplierGstinMasked: `XXXXXXXXXXX${seed.gstinLast4}`,
      supplyType: sellerState === buyerState ? 'intra_state' : 'inter_state',
      status,
      escrowState: input.isQuote || status === 'pending_payment' ? 'awaiting_payment' : status === 'delivered' ? 'settled' : status === 'shipped' ? 'released' : 'held',
      lines: e.lines,
      taxablePaise,
      gstPaise,
      deliveryPaise,
      totalPaise: goods + deliveryPaise,
      expectedBy: input.isQuote ? null : new Date(Date.parse(input.placedAt) + (seed.pin[0] === input.shipTo.pincode[0] ? 4 : 7) * DAY).toISOString(),
    };
  });
  const sum = (f: (p: OrderPart) => number) => parts.reduce((n, p) => n + f(p), 0);
  return {
    id: input.id,
    number: input.number,
    buyerKind: input.buyer.kind,
    placedAt: input.placedAt,
    status,
    isQuote: input.isQuote,
    poNumber: input.poNumber,
    buyerGstin: input.buyer.kind === 'school' ? input.buyer.school.gstin : null,
    forChild: input.forChild,
    shipTo: input.shipTo,
    parts,
    taxablePaise: sum((p) => p.taxablePaise),
    gstPaise: sum((p) => p.gstPaise),
    deliveryPaise: sum((p) => p.deliveryPaise),
    totalPaise: sum((p) => p.totalPaise),
    paymentMethod: input.paymentMethod,
  };
}

/** Two past orders for each demo buyer, so the orders page is never empty in a demo. */
export function fixtureOrders(kind: Buyer['kind'], now: number): Order[] {
  const buyer = fixtureBuyer(kind);
  const c = buyer.campuses[0]!;
  const shipTo = { name: buyer.name, phone: '+91 98450 12345', address: `${c.address}, ${c.city}`, pincode: c.pin, campusName: c.name };
  const make = (n: number, days: number, status: Order['status'], lines: { slug: string; variantId: string; qty: number }[], extra: Partial<Parameters<typeof buildOrder>[0]> = {}) => {
    const o = buildOrder({
      id: `ord_demo_${kind}_${n}`,
      number: `MK-26-${kind === 'school' ? 4 : 7}${String(1200 + n * 37).padStart(5, '0')}`,
      buyer,
      placedAt: new Date(now - days * DAY).toISOString(),
      isQuote: false,
      poNumber: kind === 'school' ? `GPS/PO/26-27/${String(80 + n).padStart(4, '0')}` : null,
      forChild: kind === 'parent' ? { name: 'Aarav Menon', className: 'Class 6 B' } : null,
      shipTo,
      lines,
      paymentMethod: kind === 'school' ? 'NEFT against invoice, held in escrow' : 'UPI',
      status,
      now,
      ...extra,
    });
    return 'error' in o ? null : o;
  };
  const list =
    kind === 'school'
      ? [
          make(1, 6, 'shipped', [
            { slug: 'microscope', variantId: 'microscope-1', qty: 12 },
            { slug: 'safety-goggles', variantId: 'safety-goggles-1', qty: 40 },
          ]),
          make(2, 34, 'delivered', [
            { slug: 'classroom-desk', variantId: 'classroom-desk-2', qty: 40 },
            { slug: 'whiteboard', variantId: 'whiteboard-1', qty: 2 },
          ]),
        ]
      : [
          make(1, 3, 'accepted', [
            { slug: 'blazer', variantId: 'blazer-5', qty: 1 },
            { slug: 'school-shirt', variantId: 'school-shirt-5', qty: 3 },
          ]),
          make(2, 52, 'delivered', [
            { slug: 'textbook-set', variantId: 'textbook-set-6', qty: 1 },
            { slug: 'coloured-pencils', variantId: 'coloured-pencils-1', qty: 1 },
          ]),
        ];
  return list.filter((o): o is Order => o !== null);
}

export const categoryOfSlug = (slug: string): Category | null => PRODUCTS.find((p) => p.slug === slug)?.cat ?? null;
