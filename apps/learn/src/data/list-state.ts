/**
 * A paged list's state - page, page size, sort, search and filters - and its
 * two translations: to and from the page's URL, so a link reopens the same
 * list, and to the API's list contract (META-77), so the server pages, sorts
 * and filters and the browser never holds more than one page.
 *
 * Plain functions with no React, so every rule here is tested on its own.
 *
 *   ?page=3&size=50&sort=stars.desc&q=slow&stars=1,2&replied=false
 *
 * A table on a page with another gives itself a prefix ("r." -> ?r.page=2),
 * and the two keep out of each other's way. A value equal to the default is
 * left out of the URL, so an untouched list has a clean address.
 */

export interface SortState {
  id: string;
  desc: boolean;
}

export interface ListState {
  page: number;
  pageSize: number;
  sort: SortState | null;
  q: string;
  /** Each filter's chosen values; a filter with none chosen is absent. */
  filters: Record<string, string[]>;
}

export interface ListSpec {
  /** Prefix for this list's URL keys, when a page has more than one. */
  prefix?: string;
  pageSizes: readonly number[];
  defaultPageSize: number;
  defaultSort?: SortState | null;
  /**
   * Each sortable column, and the API's word for each direction: the API
   * names its orders ("highest", "newest") rather than taking a column.
   */
  sorts: Record<string, { asc: string; desc: string }>;
  /** Filters this list knows; any other key in the URL is not its own. */
  filters: readonly string[];
  /** A filter the API takes as a single value (a boolean, an id), not a list. */
  single?: readonly string[];
}

export const firstPage = (spec: ListSpec): ListState => ({
  page: 1,
  pageSize: spec.defaultPageSize,
  sort: spec.defaultSort ?? null,
  q: '',
  filters: {},
});

const key = (spec: ListSpec, name: string): string => `${spec.prefix ?? ''}${name}`;

/** What the address says, with anything malformed or unknown dropped rather than trusted. */
export function readListState(params: URLSearchParams, spec: ListSpec): ListState {
  const base = firstPage(spec);
  const page = Number(params.get(key(spec, 'page')));
  const size = Number(params.get(key(spec, 'size')));
  const sortRaw = params.get(key(spec, 'sort'));
  let sort = base.sort;
  if (sortRaw) {
    const [id, dir] = sortRaw.split('.');
    if (id && id in spec.sorts && (dir === 'asc' || dir === 'desc')) sort = { id, desc: dir === 'desc' };
  }
  const filters: Record<string, string[]> = {};
  for (const name of spec.filters) {
    const raw = params.get(key(spec, name));
    const values = raw
      ? [...new Set(raw.split(',').map((v) => v.trim()).filter(Boolean))].slice(0, 20)
      : [];
    if (values.length) filters[name] = values;
  }
  return {
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
    pageSize: spec.pageSizes.includes(size) ? size : base.pageSize,
    sort,
    q: (params.get(key(spec, 'q')) ?? '').slice(0, 100),
    filters,
  };
}

/** The address for a state, keeping every key that is not this list's. */
export function writeListState(state: ListState, spec: ListSpec, current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  const set = (name: string, value: string | null) => {
    if (value === null) next.delete(key(spec, name));
    else next.set(key(spec, name), value);
  };
  const def = spec.defaultSort ?? null;
  set('page', state.page > 1 ? String(state.page) : null);
  set('size', state.pageSize !== spec.defaultPageSize ? String(state.pageSize) : null);
  const sameSort = state.sort?.id === def?.id && state.sort?.desc === def?.desc;
  set('sort', state.sort && !sameSort ? `${state.sort.id}.${state.sort.desc ? 'desc' : 'asc'}` : null);
  set('q', state.q.trim() ? state.q.trim() : null);
  for (const name of spec.filters) {
    const values = state.filters[name] ?? [];
    set(name, values.length ? values.join(',') : null);
  }
  return next;
}

/** The API's query for a state: the list contract's names, the API's sort words. */
export function toApiQuery(state: ListState, spec: ListSpec): URLSearchParams {
  const out = new URLSearchParams();
  out.set('page', String(state.page));
  out.set('pageSize', String(state.pageSize));
  if (state.sort) {
    const words = spec.sorts[state.sort.id];
    if (words) out.set('sort', state.sort.desc ? words.desc : words.asc);
  }
  if (state.q.trim()) out.set('q', state.q.trim());
  for (const name of spec.filters) {
    const values = state.filters[name];
    if (!values?.length) continue;
    // A single-valued filter with two values chosen means both: no filter.
    if (spec.single?.includes(name)) {
      if (values.length === 1) out.set(name, values[0]!);
    } else {
      out.set(name, values.join(','));
    }
  }
  return out;
}

// --------------------------------------------------------------- changes

/** A filter, a search or a page size changes what page 1 is: back to it. */
export const withFilter = (s: ListState, name: string, values: string[]): ListState => {
  const filters = { ...s.filters };
  if (values.length) filters[name] = values;
  else delete filters[name];
  return { ...s, filters, page: 1 };
};
/** Several filters in one move - a date range's two ends - so the page changes once. */
export const withFilters = (s: ListState, patch: Record<string, string[]>): ListState =>
  Object.entries(patch).reduce((acc, [name, values]) => withFilter(acc, name, values), s);
export const withQuery = (s: ListState, q: string): ListState => ({ ...s, q, page: 1 });
export const withPageSize = (s: ListState, pageSize: number): ListState => ({ ...s, pageSize, page: 1 });
export const withSort = (s: ListState, sort: SortState | null): ListState => ({ ...s, sort, page: 1 });
export const withPage = (s: ListState, page: number): ListState => ({ ...s, page: Math.max(1, page) });
export const cleared = (s: ListState, spec: ListSpec): ListState => ({ ...firstPage(spec), pageSize: s.pageSize });

/** Whether anything narrows the list: what decides "nothing yet" from "nothing matches". */
export const isFiltered = (s: ListState): boolean => Boolean(s.q.trim()) || Object.keys(s.filters).length > 0;

/** The last page there is, for a total; at least 1. */
export const lastPage = (total: number, pageSize: number): number => Math.max(1, Math.ceil(total / pageSize));

/**
 * Which page numbers a pager draws, with null for a gap: the first and last,
 * the current with one either side, at most seven, so the row keeps its width.
 */
export function pageNumbers(page: number, last: number): (number | null)[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  const wanted = new Set([1, last, page, page - 1, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => wanted.add(n));
  if (page >= last - 2) [last - 3, last - 2, last - 1].forEach((n) => wanted.add(n));
  const pages = [...wanted].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  let previous = 0;
  for (const n of pages) {
    if (n - previous === 2) out.push(previous + 1);
    else if (n - previous > 2) out.push(null);
    out.push(n);
    previous = n;
  }
  return out;
}
