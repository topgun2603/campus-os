/**
 * Walking the audit trail a page at a time (S4-WEB-75).
 *
 * The server pages by cursor: a page hands back the cursor of the one after
 * it, and there is no way to ask for "page 3". So Previous cannot be a request;
 * it is a step back through pages already read. The trail is the pages visited
 * so far and where the reader is among them. Next reads ahead only when it has
 * not been there yet, and Previous never touches the network, so going back to
 * page 1 shows the same rows without fetching page 1 again.
 *
 * Plain values in, plain values out, so the stepping can be tested without a
 * browser: the screen keeps one of these in state and swaps it for the next.
 */
export interface Trail<P> {
  pages: P[];
  /** Zero-based; the page the reader sees is `index + 1`. */
  index: number;
}

interface Paged {
  nextCursor?: string | null | undefined;
}

export type PageLoader<P, F> = (cursor: string | null, filters: F, size: number) => Promise<P>;

/** Page 1 of whatever the filters and page size now ask for. */
export async function startTrail<P extends Paged, F>(load: PageLoader<P, F>, filters: F, size: number): Promise<Trail<P>> {
  return { pages: [await load(null, filters, size)], index: 0 };
}

/** One page on: a page already read is shown again, a new one is fetched with the cursor the last one gave. */
export async function nextTrail<P extends Paged, F>(
  load: PageLoader<P, F>,
  trail: Trail<P>,
  filters: F,
  size: number,
): Promise<Trail<P>> {
  const ahead = trail.pages[trail.index + 1];
  if (ahead) return { pages: trail.pages, index: trail.index + 1 };
  const cursor = trail.pages[trail.index]?.nextCursor;
  if (!cursor) return trail;
  const next = await load(cursor, filters, size);
  return { pages: [...trail.pages, next], index: trail.index + 1 };
}

/** One page back, from memory. */
export function previousTrail<P>(trail: Trail<P>): Trail<P> {
  return trail.index > 0 ? { pages: trail.pages, index: trail.index - 1 } : trail;
}

export const currentPage = <P>(trail: Trail<P>): P | undefined => trail.pages[trail.index];

export const hasPrevious = <P>(trail: Trail<P>): boolean => trail.index > 0;

export const hasNext = <P extends Paged>(trail: Trail<P>): boolean =>
  trail.index + 1 < trail.pages.length || Boolean(trail.pages[trail.index]?.nextCursor);

// ------------------------------------------------------------------- dates

/** The same day, n days later (or earlier), as YYYY-MM-DD. Calendar arithmetic, so no time zone enters. */
export function addDays(day: string, n: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/**
 * The person's days as the API's instants.
 *
 * The person picks whole days in India, and picks the last one as the last day
 * they want. The API's `to` is exclusive, so it is sent as the start of the
 * day after.
 */
export function rangeQuery(from: string, to: string): { from?: string; to?: string } {
  return {
    ...(from ? { from: new Date(`${from}T00:00:00+05:30`).toISOString() } : {}),
    ...(to ? { to: new Date(`${addDays(to, 1)}T00:00:00+05:30`).toISOString() } : {}),
  };
}
