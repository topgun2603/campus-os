/**
 * The demo catalogue, built from the seeds into the exact shapes the API will
 * serve (MARKET_DEMO=1 only). Deterministic: the same seed draws the same
 * page every time, so screenshots and tests agree.
 */
import type { Buyer, Category, FulfilmentMethod, Offer, Order, OrderLine, OrderPart, PriceTier, Product, ProductBadge, ProductSummary, Seller, SellerRef, StockState, Variant } from '../market-api.ts';
import { DEMO_FEE, DELIVERY, feeOf, lineMoney, splitInclusive, taxableFor, withGst } from '../cart.ts';
import { haversineKm, type GeoPoint, type ShopHours } from '../geo.ts';
import { PRINT_GST_BP, PRINT_SAC, printLabel, quoteJob, safeFileName, validPrintOptions, type PrintOptions } from '../print.ts';
import { EDITORIAL, PHOTOS } from './photos.ts';
import { PRODUCTS, type ProductSeed } from './products.ts';
import { SELLERS } from './sellers.ts';
import { SHOPS, hash, shopStock, shopStocks } from './shops.ts';

export { taxableFor };

const DAY = 86_400_000;

/** A print job's line: not a product in the catalogue, priced from the shop's rates. */
export const PRINT_SLUG = 'print';
export const PRINT_IMAGE = '/demo/copier.jpg';
const MAX_COPIES = 500;

const initials = (name: string): string =>
  name
    .replace(/&/g, ' ')
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('');

/** Where the workshops are, and the town's own hours. They take a walk-in like any shop. */
const MAKER_PLACE: Record<string, [number, number, string]> = {
  'vigyan-scientific': [30.3397, 76.8421, 'Industrial Area'],
  'labmate-educational': [18.4954, 73.8816, 'Market Yard'],
  'khelkood-sports': [31.3408, 75.5571, 'Basti Nau'],
  'shivam-sports-works': [28.9845, 77.7064, 'Sports Goods Complex'],
  'sthapatya-furniture': [12.9847, 77.5114, 'Peenya'],
  'kagaz-and-co': [9.4533, 77.8024, 'Sattur Road'],
  'threadline-uniforms': [11.1085, 77.3411, 'Avinashi Road'],
  'pustak-bharati': [28.6448, 77.2167, 'Daryaganj'],
  'digishala': [17.4483, 78.3915, 'Madhapur'],
  'swachh-campus': [23.0225, 72.5114, 'Bodakdev'],
};
const WORKSHOP_HOURS: ShopHours = { opens: 9 * 60 + 30, closes: 18 * 60 + 30, closedOn: 0 };
const ALL_SERVICES = { delivery: true, pickup: true, cod: true };

const sellerRefs = new Map<string, SellerRef>([
  ...SELLERS.map((s): [string, SellerRef] => {
    const [lat, lng, area] = MAKER_PLACE[s.slug] ?? [20.5937, 78.9629, s.city];
    return [
      s.slug,
      { slug: s.slug, name: s.name, kind: 'maker', area, city: s.city, state: s.state, pin: s.pin, address: `${area}, ${s.city}`, lat, lng, hours: WORKSHOP_HOURS, services: ALL_SERVICES, print: null, rating: s.rating, verified: true, initials: initials(s.name), palette: s.palette },
    ];
  }),
  ...SHOPS.map((s): [string, SellerRef] => [
    s.slug,
    { slug: s.slug, name: s.name, kind: s.kind, area: s.area, city: s.city, state: s.state, pin: s.pin, address: `${s.address}, ${s.city}`, lat: s.lat, lng: s.lng, hours: s.hours, services: ALL_SERVICES, print: s.print, rating: s.rating, verified: true, initials: initials(s.name), palette: hash(s.slug) % 6 },
  ]),
]);

function refOf(slug: string): SellerRef {
  const r = sellerRefs.get(slug);
  if (!r) throw new Error(`The fixture names a seller that does not exist: ${slug}`);
  return r;
}

const bannerOf = (key: string): { src: string; alt: string } => {
  if (key === 'xerox-stand') return { src: '/demo/xerox-stand.jpg', alt: 'A photocopying counter with its price board out front' };
  const photo = PHOTOS[key]?.[0];
  return photo ? { src: photo.src, alt: photo.alt } : { src: EDITORIAL['hero']!.src, alt: EDITORIAL['hero']!.alt };
};

export function fixtureSellers(): Omit<Seller, 'products'>[] {
  return [
    ...SELLERS.map((s) => ({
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
      banner: bannerOf(s.bannerFrom),
    })),
    ...SHOPS.map((s) => ({
      ...refOf(s.slug),
      legalName: s.name,
      gstinMasked: `XXXXXXXXXXX${String((hash(s.slug) % 9000) + 1000)}`,
      since: s.since,
      tagline: s.tagline,
      about: [`A neighbourhood shop in ${s.area}, ${s.city}, since ${s.since}. Order here and collect it on your way home, or have it brought to your door; pay online or in cash.`],
      categories: s.categories,
      reviews: s.reviews,
      ordersServed: s.ordersServed,
      onTimePct: 90 + (hash(s.slug) % 9),
      responseHours: 1 + (hash(s.slug) % 3),
      banner: bannerOf(s.banner),
    })),
  ];
}

// ------------------------------------------------------------- shop offers

/** How far a shop can be and still count as near. */
export const NEAR_KM = 50;

export function shopsNear(point: GeoPoint, withinKm = NEAR_KM): SellerRef[] {
  return [...sellerRefs.values()].filter((s) => s.kind !== 'maker' && haversineKm(point, s) <= withinKm);
}

/** A shop's price for a product: one price, the maker's first tier moved by the shop's bias, to the whole rupee. */
function shopTier(seed: { priceBias: number }, p: Pick<Product, 'tiers' | 'gstRateBp'>): PriceTier {
  const makerIncl = withGst(p.tiers[0]!.unitPricePaise, p.gstRateBp);
  const rupees = Math.max(1, Math.round((makerIncl * (100 + seed.priceBias)) / 100 / 100));
  return { minQty: 1, unitPricePaise: taxableFor(rupees * 100, p.gstRateBp) };
}

const shopSeeds = new Map(SHOPS.map((s) => [s.slug, s]));

/** How many products a shop keeps. The answer only changes with the seed, so it is worked out once. */
const keptCounts = new Map<string, number>();
export function shopProductCount(slug: string, products: readonly Product[]): number {
  const known = keptCounts.get(slug);
  if (known !== undefined) return known;
  const seed = shopSeeds.get(slug);
  const n = seed ? products.filter((p) => shopStocks(seed, p)).length : 0;
  keptCounts.set(slug, n);
  return n;
}

/** A product with the shops that keep it, nearest first, and the closest one for its card. */
export function withNearby(p: Product, near: GeoPoint | null, shops: readonly SellerRef[]): Product {
  const offers: Offer[] = [];
  for (const s of shops) {
    const seed = shopSeeds.get(s.slug);
    if (!seed || !shopStocks(seed, p)) continue;
    offers.push({ seller: s, tiers: [shopTier(seed, p)], stock: shopStock(s.slug, p.slug), km: near ? haversineKm(near, s) : null, isMaker: false });
  }
  offers.sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
  const first = offers[0];
  const maker: Offer = { seller: p.seller, tiers: p.tiers, stock: p.variants.reduce((n, v) => n + v.stock, 0), km: near ? haversineKm(near, p.seller) : null, isMaker: true };
  return {
    ...p,
    offers: [maker, ...offers],
    shopCount: offers.length,
    nearest: first && first.km !== null ? { sellerSlug: first.seller.slug, sellerName: first.seller.name, area: first.seller.area, km: first.km, pricePaise: first.tiers[0]!.unitPricePaise } : null,
  };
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
      nearest: null,
      shopCount: 0,
      offers: [],
      quick: variants.length === 1 ? { variantId: variants[0]!.id, stock: variants[0]!.stock, tiers, quoteAboveQty: seed.quote ?? null } : null,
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
    nearest: p.nearest,
    shopCount: p.shopCount,
    quick: p.quick,
  };
}

// ------------------------------------------------------------------ buyers

const CAMPUSES = [
  { id: 'cmp_main', name: 'Greenfield Public School, Whitefield', address: 'Survey 42, ITPL Main Road, Whitefield', city: 'Bengaluru', pin: '560066', stateCode: '29' },
  { id: 'cmp_north', name: 'Greenfield Public School, Hebbal', address: '14 Bellary Road, Hebbal', city: 'Bengaluru', pin: '560024', stateCode: '29' },
  { id: 'cmp_mys', name: 'Greenfield Public School, Mysuru', address: '7 Hunsur Road, Bogadi', city: 'Mysuru', pin: '570026', stateCode: '29' },
];

export function fixtureBuyer(kind: Buyer['kind']): Buyer {
  if (kind === 'shopper') return { kind: 'shopper', name: 'Priya Nair', phone: '+91 98860 45678', campuses: [] };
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
  lines: { slug: string; variantId: string; qty: number; sellerSlug?: string | undefined; print?: PrintOptions | undefined; fileName?: string | undefined }[];
  paymentMethod: string;
  status?: Order['status'];
  /** How each seller's part reaches the buyer. A seller not named here delivers. */
  methods?: Record<string, FulfilmentMethod>;
  cash?: boolean;
  now: number;
}): Order | { error: string } {
  const products = new Map(fixtureProducts(input.now).map((p) => [p.slug, p]));
  const bySeller = new Map<string, { seller: SellerRef; lines: OrderLine[] }>();
  for (const l of input.lines) {
    if (l.slug === PRINT_SLUG) {
      const shop = l.sellerSlug ? sellerRefs.get(l.sellerSlug) : undefined;
      if (!shop?.print) return { error: `not-offered:${l.slug}` };
      if (!validPrintOptions(l.print) || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > MAX_COPIES) return { error: `quantity:${l.slug}` };
      // The server's own price, from the shop's rates: nothing in the basket is believed.
      const quote = quoteJob(l.print, shop.print);
      if (!quote) return { error: `not-offered:${l.slug}` };
      const totalPaise = quote.perCopyPaise * l.qty;
      const { taxablePaise, gstPaise } = splitInclusive(totalPaise, PRINT_GST_BP);
      const entry = bySeller.get(shop.slug) ?? { seller: shop, lines: [] };
      entry.lines.push({
        slug: PRINT_SLUG,
        skuCode: l.variantId,
        description: `Print: ${safeFileName(l.fileName) || 'your file'}`,
        variantLabel: printLabel(l.print),
        hsn: PRINT_SAC,
        image: { src: PRINT_IMAGE, alt: 'A photocopier' },
        quantity: l.qty,
        unitPricePaise: taxablePaise,
        taxablePaise,
        gstRateBp: PRINT_GST_BP,
        gstPaise,
        totalPaise,
      });
      bySeller.set(shop.slug, entry);
      continue;
    }
    const p = products.get(l.slug);
    if (!p) return { error: `unknown:${l.slug}` };
    // A parent shops their school's store; a shopper the whole market.
    if (input.buyer.kind !== 'shopper' && !p.audiences.includes(input.buyer.kind)) return { error: `not-offered:${l.slug}` };
    const v = p.variants.find((x) => x.id === l.variantId);
    if (!v) return { error: `unknown-variant:${l.variantId}` };
    if (!Number.isInteger(l.qty) || l.qty < p.minOrderQty || l.qty > 10_000) return { error: `quantity:${l.slug}` };
    // A line from a shop is priced and stocked by that shop, and the shop must actually keep it.
    const shopSeed = l.sellerSlug && l.sellerSlug !== p.seller.slug ? shopSeeds.get(l.sellerSlug) : undefined;
    if (l.sellerSlug && l.sellerSlug !== p.seller.slug && (!shopSeed || !shopStocks(shopSeed, p))) return { error: `not-offered:${l.slug}` };
    const seller = shopSeed ? refOf(shopSeed.slug) : p.seller;
    const available = shopSeed ? shopStock(shopSeed.slug, p.slug) : v.stock;
    if (!input.isQuote && l.qty > available) return { error: `stock:${l.slug}` };
    // The same arithmetic as the basket: the GST-inclusive unit price times the quantity.
    const money = lineMoney({ tiers: shopSeed ? [shopTier(shopSeed, p)] : p.tiers, gstRateBp: p.gstRateBp, quoteAboveQty: null }, l.qty);
    const label = Object.values(v.options).join(' · ') || null;
    const entry = bySeller.get(seller.slug) ?? { seller, lines: [] };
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
    bySeller.set(seller.slug, entry);
  }
  if (bySeller.size === 0) return { error: 'empty' };
  const sellers = new Map(fixtureSellers().map((s) => [s.slug, s]));
  const buyerState = input.buyer.kind === 'school' ? input.buyer.school.stateCode : '29';
  const cash = Boolean(input.cash) && !input.isQuote;
  const status = input.status ?? (input.isQuote ? 'quote_requested' : cash ? 'placed' : 'paid');
  const parts: OrderPart[] = [...bySeller.values()].map((e, i) => {
    const taxablePaise = e.lines.reduce((n, l) => n + l.taxablePaise, 0);
    const gstPaise = e.lines.reduce((n, l) => n + l.gstPaise, 0);
    const goods = taxablePaise + gstPaise;
    const pickup = input.methods?.[e.seller.slug] === 'pickup';
    const deliveryPaise = pickup || input.isQuote || goods >= DELIVERY.freeFromPaise ? 0 : withGst(DELIVERY.taxablePaise, DELIVERY.gstRateBp);
    const seed = sellers.get(e.seller.slug)!;
    const sellerState = STATE_CODE[e.seller.state] ?? '00';
    const local = e.seller.kind !== 'maker';
    return {
      id: `${input.id}-${i + 1}`,
      seller: e.seller,
      supplierGstinMasked: seed.gstinMasked,
      supplyType: sellerState === buyerState ? 'intra_state' : 'inter_state',
      status,
      escrowState: cash ? 'cash' : input.isQuote || status === 'pending_payment' ? 'awaiting_payment' : status === 'delivered' || status === 'collected' ? 'settled' : status === 'shipped' ? 'released' : 'held',
      lines: e.lines,
      taxablePaise,
      gstPaise,
      deliveryPaise,
      totalPaise: goods + deliveryPaise,
      ...feeOf(goods, DEMO_FEE),
      expectedBy: input.isQuote || pickup ? null : new Date(Date.parse(input.placedAt) + (local ? 1 : e.seller.pin[0] === input.shipTo.pincode[0] ? 4 : 7) * DAY).toISOString(),
      fulfilment: pickup ? 'pickup' : 'delivery',
      pickup: pickup
        ? {
            code: String(100000 + (hash(`${input.id}:${e.seller.slug}`) % 900000)),
            address: e.seller.address,
            area: e.seller.area,
            city: e.seller.city,
            lat: e.seller.lat,
            lng: e.seller.lng,
            hours: e.seller.hours,
            readyMinutes: e.seller.print?.readyMinutes ?? (local ? 60 : 24 * 60),
          }
        : null,
      cash,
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
    feeRateBp: DEMO_FEE.rateBp,
    feePaise: sum((p) => p.feePaise),
    feeGstPaise: sum((p) => p.feeGstPaise),
    totalPaise: sum((p) => p.totalPaise + p.feePaise + p.feeGstPaise),
    paymentMethod: input.paymentMethod,
  };
}

const STATE_CODE: Record<string, string> = { Haryana: '06', Maharashtra: '27', Punjab: '03', 'Uttar Pradesh': '09', Karnataka: '29', 'Tamil Nadu': '33', Delhi: '07', Telangana: '36', Gujarat: '24', Kerala: '32', Rajasthan: '08', 'West Bengal': '19' };

/** Two past orders for each demo buyer, so the orders page is never empty in a demo. */
export function fixtureOrders(kind: Buyer['kind'], now: number): Order[] {
  if (kind === 'shopper') return [];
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
