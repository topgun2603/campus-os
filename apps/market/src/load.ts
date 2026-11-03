/**
 * What each page fetches. Apart from the route files so the tests run the same
 * loading with a fake fetch (including one that is down) and with the fixture.
 */
import type { ApiOptions, Buyer, Category, HomeFeed, Loaded, Order, Product, ProductPage, ProductQuery, ProductSummary, Seller } from './market-api.ts';
import { EMPTY_QUERY, getBuyer, getHome, getProduct, getSeller, isDemo, listOrders, listProducts, parseProductQuery } from './market-api.ts';
import type { Session } from './bff.ts';
import { demoKindOf } from './auth/session.ts';
import { demoStore } from './demo-store.ts';

export const loadHome = (opts: ApiOptions = {}): Promise<Loaded<HomeFeed>> => getHome(opts);

export interface ListingData {
  query: ProductQuery;
  results: Loaded<ProductPage>;
}

export async function loadListing(params: Record<string, string | string[] | undefined>, category: Category | null, opts: ApiOptions = {}): Promise<ListingData> {
  const query = parseProductQuery(params, category);
  return { query, results: await listProducts(query, opts) };
}

export interface ProductData {
  product: Loaded<Product>;
  /** More from the same category, and from the same seller. */
  related: ProductSummary[];
  fromSeller: ProductSummary[];
}

export async function loadProduct(slug: string, opts: ApiOptions = {}): Promise<ProductData> {
  const product = await getProduct(slug, opts);
  if (product.kind !== 'ok') return { product, related: [], fromSeller: [] };
  const [related, seller] = await Promise.all([
    listProducts({ ...EMPTY_QUERY, category: product.data.category }, opts),
    getSeller(product.data.seller.slug, opts),
  ]);
  const fromSeller = seller.kind === 'ok' ? seller.data.products.filter((p) => p.slug !== slug).slice(0, 4) : [];
  const shown = new Set([slug, ...fromSeller.map((p) => p.slug)]);
  return {
    product,
    fromSeller,
    // Never the same card twice on one page.
    related: related.kind === 'ok' ? related.data.items.filter((p) => !shown.has(p.slug)).slice(0, 4) : [],
  };
}

export const loadSeller = (slug: string, opts: ApiOptions = {}): Promise<Loaded<Seller>> => getSeller(slug, opts);

/** The signed-in buyer's profile and their orders, newest first. */
export async function loadOrders(session: Session, opts: ApiOptions = {}): Promise<{ buyer: Loaded<Buyer>; orders: Loaded<{ items: Order[] }> }> {
  if (!session.refresh) return { buyer: { kind: 'noPermission' }, orders: { kind: 'noPermission' } };
  const demoKind = demoKindOf(session.refresh) ?? undefined;
  const token = session.access ?? '';
  const extra = isDemo(opts) && demoKind ? demoStore().list(session.refresh) : [];
  const [buyer, orders] = await Promise.all([
    getBuyer(token, { ...opts, ...(demoKind ? { demoKind } : {}) }),
    listOrders(token, { ...opts, ...(demoKind ? { demoKind } : {}), demoExtra: extra }),
  ]);
  return { buyer, orders };
}

export async function loadOrder(id: string, session: Session, opts: ApiOptions = {}): Promise<Loaded<Order>> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return { kind: 'notFound' };
  const { orders } = await loadOrders(session, opts);
  if (orders.kind !== 'ok') return orders;
  const order = orders.data.items.find((o) => o.id === id);
  return order ? { kind: 'ok', data: order } : { kind: 'notFound' };
}

export async function loadBuyer(session: Session, opts: ApiOptions = {}): Promise<Loaded<Buyer>> {
  if (!session.refresh) return { kind: 'noPermission' };
  const demoKind = demoKindOf(session.refresh) ?? undefined;
  return getBuyer(session.access ?? '', { ...opts, ...(demoKind ? { demoKind } : {}) });
}
