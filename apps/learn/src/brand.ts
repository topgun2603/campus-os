/**
 * White-label LMS (S4-PUB-24, ADR-0026): the brand this site wears on the host
 * it was asked on.
 *
 * A customer's domain points at this same site. The API says which brand, if
 * any, a host carries - only once the customer has proven the domain with a
 * TXT record - and a branded host lists that customer's courses alone unless
 * they chose to show the whole marketplace. Every other host, the
 * marketplace's own included, is the marketplace as it always was.
 *
 * Nothing here holds a colour: the brand's four colours replace the learn
 * brand's tokens as CSS custom properties, and globals.css mixes every other
 * shade from them exactly as it does from brand.learn.
 */
import type { ApiOptions, FetchLike } from './market.ts';
import { apiBase } from './market.ts';
import { configuredOrigin } from './site.ts';

export interface BrandColours {
  primary: string;
  deep: string;
  cta: string;
  ink: string;
}

export interface Brand {
  /** The host the brand was found on: what catalogue reads pass back as `brand`. */
  host: string;
  name: string;
  logoUrl: string | null;
  colours: BrandColours;
  ctaInk: string;
  primaryInk: string;
  showMarketplace: boolean;
  sellerSlug: string;
}

const HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const HEX_RE = /^#[0-9A-F]{6}$/i;

/** A Host header as sent - any case, maybe a port - to a bare host, or null. */
export function bareHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const host = raw.split(',')[0]!.trim().toLowerCase().replace(/:\d{1,5}$/, '').replace(/\.$/, '');
  return host.length <= 253 && HOST_RE.test(host) ? host : null;
}

/**
 * The brand on [host], or null. The marketplace's own host never asks: it is
 * never a brand, and the home page should not wait on a question with a known
 * answer.
 */
export async function brandForHost(
  host: string | null,
  opts: { baseUrl?: string; fetch?: FetchLike; marketplaceHost?: string | null } = {},
): Promise<Brand | null> {
  const clean = bareHost(host);
  if (!clean) return null;
  const own = opts.marketplaceHost === undefined ? (configuredOrigin()?.hostname ?? null) : opts.marketplaceHost;
  if (own && clean === own) return null;
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  try {
    const res = await doFetch(`${opts.baseUrl ?? apiBase()}/v1/market/brand?host=${encodeURIComponent(clean)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
      // A brand changes rarely; a minute is how long a paused one may linger.
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Omit<Brand, 'host'>;
    return isBrand(body) ? { ...body, host: clean } : null;
  } catch {
    // The API unreachable: the page is drawn as the marketplace, and its own
    // reads will show the error state they always have.
    return null;
  }
}

/** The catalogue options for a page on this brand: its host goes with every read. */
export const brandApi = (brand: Brand | null, opts: ApiOptions = {}): ApiOptions =>
  brand ? { ...opts, brand: brand.host } : opts;

/** Whether the page shows marketplace-wide things (shorts, other teachers) at all. */
export const showsMarketplace = (brand: Brand | null): boolean => !brand || brand.showMarketplace;

/**
 * The CSS custom properties that dress the page in [brand]: the learn brand's
 * names in globals.css, so every component follows without knowing.
 */
export function brandCss(brand: Brand): string {
  const c = brand.colours;
  const vars: Record<string, string> = {
    '--cos-brand-learn-base': c.primary,
    '--cos-brand-learn-deep': c.deep,
    '--cos-brand-learn-ink': c.ink,
    '--cos-brand-learn-look-cta': c.cta,
    '--cos-brand-learn-look-on-cta': brand.ctaInk,
    '--cos-brand-learn-look-hero-from': c.deep,
    '--cos-brand-learn-look-hero-to': c.primary,
    '--cos-brand-learn-look-on-hero': brand.primaryInk,
    '--cos-brand-learn-selected-bg': `color-mix(in oklab, ${c.primary} 14%, white)`,
    '--cos-brand-learn-selected-ink': c.deep,
    '--cos-brand-learn-look-mint': `color-mix(in oklab, ${c.primary} 10%, white)`,
    '--cos-brand-learn-look-mint-ink': c.deep,
    '--cos-brand-learn-paper': `color-mix(in oklab, ${c.primary} 5%, white)`,
    '--cos-brand-learn-look-highlight': `color-mix(in oklab, ${c.cta} 22%, white)`,
    '--cos-brand-learn-look-highlight-ink': c.ink,
  };
  // Only checked hex values are written, so nothing can close the rule early.
  const body = Object.entries(vars)
    .map(([k, v]) => `${k}:${v};`)
    .join('');
  // html:root outranks tokens.css's :root and [data-theme] rules, wherever
  // this lands among the stylesheets.
  return `html:root{${body}}`;
}

function isBrand(b: unknown): b is Omit<Brand, 'host'> {
  if (!b || typeof b !== 'object') return false;
  const o = b as Record<string, unknown>;
  const colours = o['colours'] as Record<string, unknown> | undefined;
  return (
    typeof o['name'] === 'string' &&
    (o['logoUrl'] === null || (typeof o['logoUrl'] === 'string' && o['logoUrl'].startsWith('https://'))) &&
    typeof o['showMarketplace'] === 'boolean' &&
    typeof o['sellerSlug'] === 'string' &&
    typeof o['ctaInk'] === 'string' &&
    HEX_RE.test(o['ctaInk']) &&
    typeof o['primaryInk'] === 'string' &&
    HEX_RE.test(o['primaryInk']) &&
    !!colours &&
    ['primary', 'deep', 'cta', 'ink'].every((k) => typeof colours[k] === 'string' && HEX_RE.test(colours[k]))
  );
}
