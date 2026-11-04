/**
 * A product's detail, from this site's server to the API (S4-PUB-31, on
 * S4-MKT-05): its description and specifications, variants, stock, bulk tiers
 * and photographs. Every write answers with the whole SKU, so the editor and
 * its preview redraw from what the API now holds, never from a guess.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { isResult, withSession } from '../auth/bff.ts';
import { apiBase } from '../site.ts';
import { asVendor } from './bff.ts';
import type { VendorSku } from './model.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_IMAGES = 8;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TIERS = 6;
export const MAX_SPECS = 40;

const fieldError = (field: string): BffResult => ({ status: 422, body: { error: 'fields', field }, cookies: [] });
const notFound: BffResult = { status: 404, body: { error: 'notFound' }, cookies: [] };

const isWhole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const short = (v: unknown, max: number): string | null => {
  if (v === null || v === undefined) return null;
  return typeof v === 'string' && v.trim().length <= max ? v.trim() || null : '\u0000';
};

export async function getSku(id: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(id)) return notFound;
  const r = await asVendor<VendorSku>(session, ctx, 'GET', `/v1/vendor/skus/${id}`);
  return r.ok ? { status: 200, body: r.data as unknown as Record<string, unknown>, cookies: r.cookies } : r.result;
}

type Planned = { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown } | { field: string };

/** What the editor asked for, checked here first: the first bad field is named, and the API is not asked. */
export function planSkuAction(id: string, input: unknown): Planned {
  const raw = (input ?? {}) as Record<string, unknown>;
  const base = `/v1/vendor/skus/${id}`;
  const part = (key: string): string | null => (typeof raw[key] === 'string' && UUID.test(raw[key]) ? raw[key] : null);

  const variantBody = (): Record<string, unknown> | { field: string } => {
    const size = short(raw['size'], 40);
    if (size === '\u0000') return { field: 'size' };
    const colour = short(raw['colour'], 40);
    if (colour === '\u0000') return { field: 'colour' };
    if (!size && !colour) return { field: 'size' };
    if (!isWhole(raw['stock'], 0, 1_000_000)) return { field: 'stock' };
    const price = raw['unitPricePaise'];
    if (price !== null && price !== undefined && !isWhole(price, 1, 10_000_000)) return { field: 'unitPricePaise' };
    return { size, colour, stock: raw['stock'], unitPricePaise: price ?? null };
  };

  switch (raw['action']) {
    case 'details': {
      const body: Record<string, unknown> = {};
      if (raw['description'] !== undefined) {
        const d = short(raw['description'], 5000);
        if (d === '\u0000') return { field: 'description' };
        body['description'] = d;
      }
      if (raw['specifications'] !== undefined) {
        const list = raw['specifications'];
        if (!Array.isArray(list) || list.length > MAX_SPECS) return { field: 'specifications' };
        const specs = list.map((s) => ({ name: String((s as { name?: unknown }).name ?? '').trim(), value: String((s as { value?: unknown }).value ?? '').trim() }));
        if (specs.some((s) => !s.name || s.name.length > 60 || !s.value || s.value.length > 300)) return { field: 'specifications' };
        body['specifications'] = specs;
      }
      if (raw['stock'] !== undefined) {
        if (!isWhole(raw['stock'], 0, 1_000_000)) return { field: 'stock' };
        body['stock'] = raw['stock'];
      }
      if (Object.keys(body).length === 0) return { field: 'description' };
      return { method: 'PATCH', path: base, body };
    }
    case 'addVariant': {
      const body = variantBody();
      return 'field' in body ? (body as { field: string }) : { method: 'POST', path: `${base}/variants`, body };
    }
    case 'updateVariant': {
      const variantId = part('variantId');
      if (!variantId) return { field: 'variantId' };
      const body = variantBody();
      return 'field' in body ? (body as { field: string }) : { method: 'PATCH', path: `${base}/variants/${variantId}`, body };
    }
    case 'removeVariant': {
      const variantId = part('variantId');
      return variantId ? { method: 'DELETE', path: `${base}/variants/${variantId}` } : { field: 'variantId' };
    }
    case 'stock': {
      if (!isWhole(raw['change'], -1_000_000, 1_000_000) || raw['change'] === 0) return { field: 'change' };
      const variantId = raw['variantId'] === undefined ? undefined : part('variantId');
      if (variantId === null) return { field: 'variantId' };
      return { method: 'POST', path: `${base}/stock`, body: { change: raw['change'], ...(variantId ? { variantId } : {}) } };
    }
    case 'tiers': {
      const list = raw['tiers'];
      if (!Array.isArray(list) || list.length > MAX_TIERS) return { field: 'tiers' };
      const tiers = list as { minQuantity?: unknown; unitPricePaise?: unknown }[];
      if (tiers.some((t) => !isWhole(t.minQuantity, 2, 100_000) || !isWhole(t.unitPricePaise, 1, 10_000_000))) return { field: 'tiers' };
      if (new Set(tiers.map((t) => t.minQuantity)).size !== tiers.length) return { field: 'tiers' };
      return { method: 'PUT', path: `${base}/tiers`, body: { tiers: tiers.map((t) => ({ minQuantity: t.minQuantity, unitPricePaise: t.unitPricePaise })) } };
    }
    case 'cover': {
      const imageId = part('imageId');
      return imageId ? { method: 'PATCH', path: `${base}/images/${imageId}`, body: { cover: true } } : { field: 'imageId' };
    }
    case 'altText': {
      const imageId = part('imageId');
      const alt = typeof raw['altText'] === 'string' ? raw['altText'].trim() : '';
      if (!imageId) return { field: 'imageId' };
      if (!alt || alt.length > 200) return { field: 'altText' };
      return { method: 'PATCH', path: `${base}/images/${imageId}`, body: { altText: alt } };
    }
    case 'orderImages': {
      const ids = raw['imageIds'];
      if (!Array.isArray(ids) || ids.length > MAX_IMAGES || ids.some((v) => typeof v !== 'string' || !UUID.test(v))) return { field: 'imageIds' };
      return { method: 'PUT', path: `${base}/images/order`, body: { imageIds: ids } };
    }
    case 'removeImage': {
      const imageId = part('imageId');
      return imageId ? { method: 'DELETE', path: `${base}/images/${imageId}` } : { field: 'imageId' };
    }
    default:
      return { field: 'action' };
  }
}

export async function skuAction(id: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(id)) return notFound;
  const plan = planSkuAction(id, input);
  if ('field' in plan) return fieldError(plan.field);
  const r = await asVendor<VendorSku>(session, ctx, plan.method, plan.path, plan.body);
  return r.ok ? { status: 200, body: r.data as unknown as Record<string, unknown>, cookies: r.cookies } : r.result;
}

/** A photograph on its way up: the API decides the type from the bytes and re-encodes it. */
export async function uploadSkuImage(id: string, form: FormData, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(id)) return notFound;
  const image = form.get('image');
  const altText = form.get('altText');
  if (!(image instanceof Blob) || image.size === 0) return fieldError('image');
  if (image.size > MAX_IMAGE_BYTES) return { status: 413, body: { error: 'tooLarge' }, cookies: [] };
  if (typeof altText !== 'string' || !altText.trim() || altText.trim().length > 200) return fieldError('altText');

  const doFetch = ctx.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const outcome = await withSession(session, ctx, async (token) => {
    const body = new FormData();
    body.set('image', image, 'photo');
    body.set('altText', altText.trim());
    const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
    if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
    try {
      return await doFetch(`${ctx.baseUrl ?? apiBase()}/v1/vendor/skus/${id}/images`, { method: 'POST', headers, body });
    } catch {
      return null;
    }
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return { status: 502, body: { error: 'unreachable' }, cookies };
  if (response.ok) return { status: 201, body: (await response.json()) as Record<string, unknown>, cookies };
  const words: Record<number, string> = { 403: 'forbidden', 404: 'notFound', 409: 'tooMany', 413: 'tooLarge', 415: 'notAPicture', 422: 'invalid', 429: 'busy' };
  return { status: response.status, body: { error: words[response.status] ?? 'server' }, cookies };
}

/** A photograph coming down. The token stays on this server, so the browser asks here. */
export async function skuImage(
  id: string,
  imageId: string,
  session: SessionCookies,
  ctx: BffContext,
): Promise<{ response: Response; cookies: BffResult['cookies'] } | BffResult> {
  if (!UUID.test(id) || !UUID.test(imageId)) return notFound;
  const doFetch = ctx.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const outcome = await withSession(session, ctx, async (token) => {
    try {
      return await doFetch(`${ctx.baseUrl ?? apiBase()}/v1/vendor/skus/${id}/images/${imageId}`, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      return null;
    }
  });
  if (isResult(outcome)) return outcome;
  if (!outcome.response?.ok) return { ...notFound, cookies: outcome.cookies };
  return { response: outcome.response, cookies: outcome.cookies };
}
