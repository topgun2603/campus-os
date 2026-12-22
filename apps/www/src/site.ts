/**
 * Where the marketing site lives, what it is called, and where each product's
 * buttons go. All configuration: the name and the domains are an open owner
 * question, so no page writes either as a literal.
 */

const originOf = (raw: string | undefined): URL | null => {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? new URL(url.origin) : null;
  } catch {
    return null;
  }
};

export const configuredOrigin = (): URL | null => originOf(process.env['WWW_ORIGIN']);

/** Falls back to the dev server; `robots.ts` refuses all crawling in that case. */
export const siteOrigin = (): URL => configuredOrigin() ?? new URL(`http://localhost:${process.env['PORT'] ?? '3600'}`);

export const siteName = (): string => process.env['WWW_NAME']?.trim() || 'Realtime Schools';

const origin = (name: string, devPort: number): string =>
  (originOf(process.env[name]) ?? new URL(`http://localhost:${devPort}`)).origin;

/** Each product's own front door. */
export const portals = () => ({
  console: origin('CONSOLE_ORIGIN', 5173),
  learn: origin('LEARN_ORIGIN', 3200),
  vendor: origin('VENDOR_ORIGIN', 3300),
  careers: origin('CAREERS_ORIGIN', 3400),
});

/**
 * "Talk to us". The sales address is the owner's to give; until SALES_EMAIL is
 * set the button opens the console rather than a form that reaches nobody.
 */
export function talkHref(product?: string): string {
  const email = process.env['SALES_EMAIL']?.trim();
  if (!email) return portals().console;
  return product ? `mailto:${email}?subject=${encodeURIComponent(`${product} for our school`)}` : `mailto:${email}`;
}
