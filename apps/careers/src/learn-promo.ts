/**
 * Where the Campus Learn promotions on this site lead.
 *
 * Every promotion links to /go/teach?from=<placement> on this site, never to
 * Learn directly: the pages are built ahead of time, and LEARN_ORIGIN is known
 * only to the running server. The route reads it at the click, notes which
 * placement was clicked, and redirects to Learn's teach page with UTM tags so
 * Learn's own numbers can tell the placements apart.
 */

export const PLACEMENTS = ['home', 'board', 'board-empty', 'job'] as const;
export type Placement = (typeof PLACEMENTS)[number];

/**
 * The index of the opening the board's promotion follows: the fourth, or the
 * last on a shorter page. -1 for an empty page, which shows its own note.
 */
export const promoAfter = (openings: number): number => Math.min(4, openings) - 1;

export const promoHref = (from: Placement): string => `/go/teach?from=${from}`;

export const placementOf = (raw: string | null): Placement | null =>
  (PLACEMENTS as readonly string[]).includes(raw ?? '') ? (raw as Placement) : null;

/**
 * The teach page on Learn for a click from `from`. Null when Learn's origin is
 * not configured in production: a promotion must never lead to localhost.
 */
export function teachTarget(from: Placement | null, env: Record<string, string | undefined> = process.env): URL | null {
  let origin: URL | null = null;
  try {
    const raw = env['LEARN_ORIGIN'];
    if (raw) {
      const url = new URL(raw);
      if (url.protocol === 'https:' || url.protocol === 'http:') origin = new URL(url.origin);
    }
  } catch {
    origin = null;
  }
  if (!origin) {
    if (env['NODE_ENV'] === 'production') return null;
    origin = new URL('http://localhost:3200');
  }
  const target = new URL('/teach', origin);
  target.searchParams.set('utm_source', 'careers');
  target.searchParams.set('utm_medium', 'display');
  target.searchParams.set('utm_campaign', 'teach_from_home');
  if (from) target.searchParams.set('utm_content', from);
  return target;
}
