/**
 * The server half of the list contract (META-77): the query a route handler
 * forwards to the API, rebuilt from known keys, each one checked - never the
 * browser's query passed on as it came. Page, page size (1-100), search,
 * a sort from the list's own words, and the list's own filters.
 */

export type Check = (value: string) => boolean;

export const isDay: Check = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isBool: Check = (v) => v === 'true' || v === 'false';
export const isUuid: Check = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const oneOf =
  (...allowed: string[]): Check =>
  (v) => allowed.includes(v);
/** A comma list where every value is one of these; duplicates dropped. */
export const listOf =
  (...allowed: string[]): Check =>
  (v) => v.split(',').every((x) => allowed.includes(x));

export function apiListQuery(input: URLSearchParams, sorts: readonly string[], filters: Record<string, Check> = {}): URLSearchParams {
  const out = new URLSearchParams();
  const page = Number(input.get('page'));
  const size = Number(input.get('pageSize'));
  if (Number.isInteger(page) && page >= 1 && page <= 10_000) out.set('page', String(page));
  if (Number.isInteger(size) && size >= 1 && size <= 100) out.set('pageSize', String(size));
  const sort = input.get('sort');
  if (sort && sorts.includes(sort)) out.set('sort', sort);
  const q = (input.get('q') ?? '').trim();
  if (q) out.set('q', q.slice(0, 100));
  for (const [key, ok] of Object.entries(filters)) {
    const v = input.get(key);
    if (v !== null && v !== '' && ok(v)) out.set(key, v.includes(',') ? [...new Set(v.split(','))].join(',') : v);
  }
  return out;
}
