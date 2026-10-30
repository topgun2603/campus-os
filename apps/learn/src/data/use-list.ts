'use client';

/**
 * The hooks behind <DataTable> and <DataList>: the list's state in the URL,
 * and its pages through TanStack Query.
 *
 * The state is read from the address on every render and written back with
 * router.replace, so Back leaves the list rather than undoing each filter,
 * and a copied link opens the same view. Typing into search waits 300ms
 * before the address (and so the query) changes.
 *
 * A page is fetched from this site's own route handler (which carries the
 * session to the API) by the state's API query. Changing the page keeps the
 * last page on screen, dimmed, until the next one lands - placeholderData -
 * so the table never jumps to a skeleton between pages.
 */
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cleared,
  readListState,
  toApiQuery,
  withFilter,
  withFilters,
  withPage,
  withPageSize,
  withQuery,
  withSort,
  writeListState,
  type ListSpec,
  type ListState,
  type SortState,
} from './list-state.ts';

/** One page in the list contract's shape, plus whatever extras a list carries (facets, a summary). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type ListErrorKind = 'offline' | 'signed-out' | 'forbidden' | 'not-found' | 'server';

export class ListError extends Error {
  constructor(readonly kind: ListErrorKind) {
    super(kind);
  }
}

const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** GETs one page; throws a ListError, which the table turns into its state. */
export async function fetchPage<P>(url: string, query: URLSearchParams, signal?: AbortSignal): Promise<P> {
  if (offline()) throw new ListError('offline');
  let response: Response;
  try {
    response = await fetch(`${url}${url.includes('?') ? '&' : '?'}${query}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new ListError(offline() ? 'offline' : 'server');
  }
  if (response.ok) return (await response.json()) as P;
  throw new ListError(
    response.status === 401
      ? 'signed-out'
      : response.status === 403
        ? 'forbidden'
        : response.status === 404
          ? 'not-found'
          : 'server',
  );
}

/** Never retry what retrying cannot fix. */
const retry = (count: number, error: unknown): boolean =>
  count < 2 && !(error instanceof ListError && error.kind !== 'server');

export interface ListControls {
  state: ListState;
  /** What the search box shows: ahead of the URL while typing. */
  typed: string;
  setTyped: (q: string) => void;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  setSort: (sort: SortState | null) => void;
  setFilter: (name: string, values: string[]) => void;
  setFilters: (patch: Record<string, string[]>) => void;
  clear: () => void;
}

export function useListState(spec: ListSpec): ListControls {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const state = useMemo(() => readListState(new URLSearchParams(params.toString()), spec), [params, spec]);

  const go = useCallback(
    (next: ListState) => {
      const search = writeListState(next, spec, new URLSearchParams(params.toString())).toString();
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    },
    [params, pathname, router, spec],
  );

  const [typed, setTypedRaw] = useState(state.q);
  const lastSent = useRef(state.q);
  // Someone else changed the URL (Back, a cleared filter): the box follows.
  useEffect(() => {
    if (state.q !== lastSent.current) {
      lastSent.current = state.q;
      setTypedRaw(state.q);
    }
  }, [state.q]);
  useEffect(() => {
    if (typed === state.q) return;
    const t = setTimeout(() => {
      lastSent.current = typed;
      go(withQuery(state, typed));
    }, 300);
    return () => clearTimeout(t);
  }, [typed, state, go]);

  return {
    state,
    typed,
    setTyped: setTypedRaw,
    setPage: (page) => go(withPage(state, page)),
    setPageSize: (size) => go(withPageSize(state, size)),
    setSort: (sort) => go(withSort(state, sort)),
    setFilter: (name, values) => go(withFilter(state, name, values)),
    setFilters: (patch) => go(withFilters(state, patch)),
    clear: () => {
      setTypedRaw('');
      lastSent.current = '';
      go(cleared(state, spec));
    },
  };
}

/** One page of a numbered list, the last one kept while the next loads. */
export function usePagedList<P extends Page<unknown>>(
  key: string,
  url: string,
  spec: ListSpec,
  state: ListState,
  /** Ask again every so often while the page says something is still changing (a clip processing). */
  refetchEvery?: ((page: P) => number | false)  ,
) {
  const query = toApiQuery(state, spec);
  return useQuery<P, Error>({
    queryKey: ['list', key, url, query.toString()],
    queryFn: ({ signal }) => fetchPage<P>(url, query, signal),
    placeholderData: keepPreviousData,
    retry,
    staleTime: 20_000,
    ...(refetchEvery ? { refetchInterval: (q: { state: { data: P | undefined } }) => (q.state.data ? refetchEvery(q.state.data) : false) } : {}),
  });
}

/**
 * A feed that grows by "Show more" - reviews and doubts for a learner - on
 * the same contract: page after page appended, the total from the first.
 */
export function useFeed<P extends Page<unknown>>(key: string, url: string, spec: ListSpec, state: ListState) {
  return useInfiniteQuery<P, Error>({
    queryKey: ['feed', key, url, toApiQuery({ ...state, page: 1 }, spec).toString()],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      fetchPage<P>(url, toApiQuery({ ...state, page: pageParam as number }, spec), signal),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    retry,
    staleTime: 20_000,
  });
}

/** A table's own settings that are not the list's: kept per table in this browser. */
export function useStoredSetting<T>(storageKey: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) setValue(JSON.parse(raw) as T);
    } catch {
      // A private window or blocked storage: the defaults are fine.
    }
  }, [storageKey]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(v));
      } catch {
        // Not kept; still applied.
      }
    },
    [storageKey],
  );
  return [value, set];
}
