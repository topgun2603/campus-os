'use client';

/**
 * The website's data table (S4-PUB-19): TanStack Table for the columns, the
 * header's sort state and which columns show; TanStack Query for the pages;
 * shadcn for every pixel. Everything a list can do is the server's - it pages,
 * sorts, searches and filters - so the browser holds one page and is told
 * the total, and "Showing 41-60 of 312" is the truth about the whole list.
 *
 *   <DataTable id="studio-reviews" url="/api/studio/reviews" spec={SPEC}
 *              columns={COLUMNS} facets={[...]} dates card={...} />
 *
 * What a visitor can change: search; a faceted filter per field, each option
 * with how many rows choosing it would leave; a date range; the sort, from a
 * column's header; which columns show and how tall the rows are (kept in this
 * browser per table); the page size and the page. All of the list's own state
 * is in the URL. On a phone the rows become cards.
 *
 * States: loading (skeleton rows in the table's own shape, so nothing moves
 * when the page lands); updating (the last page stays, dimmed, under a thin
 * bar); empty; filtered to nothing (with Reset); offline; error (with Try
 * again); signed out; no permission.
 *
 * <DataTableView> is the same table with the state handed in, which is what
 * the tests render; <DataTable> wires it to the URL and the query.
 */
import {
  columnVisibilityFeature,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from '@tanstack/react-table';
import { motion } from 'framer-motion';
import { ArrowDown, ArrowUp, ArrowUpDown, CloudOff, Inbox, Lock, LogIn, RotateCcw, SearchX, TriangleAlert } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { firstPage, isFiltered, type ListSpec, type ListState, type SortState } from './list-state.ts';
import { DateFilter, FacetFilter, Pager, SearchBox, ViewMenu, type Density, type FacetOption, type Layout } from './table-parts.tsx';
import { tableStrings, type TableStrings } from './table-strings.ts';
import { ListError, useListState, usePagedList, useStoredSetting, type ListControls, type Page } from './use-list.ts';

const FEATURES = tableFeatures({ rowPaginationFeature, rowSortingFeature, columnVisibilityFeature });

/** A column. `header` a string, so the view menu can name it. */
export type Column<T extends RowData> = ColumnDef<typeof FEATURES, T, unknown> & {
  id: string;
  header: string;
  /** Kept out of the view menu: the column a row is known by. */
  enableHiding?: boolean;
  /** Hidden until someone shows it. */
  hiddenByDefault?: boolean;
  /** Classes for the cells: width, alignment. */
  className?: string;
};

export interface Facet<P> {
  /** The filter's name, in the URL and the API's query. */
  name: string;
  title: string;
  options: FacetOption[];
  /** How many rows each option would leave, from the page the API sent. */
  counts?: (page: P) => Record<string, number>;
}

export type TableStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; updating: boolean }
  | { kind: 'error'; error: 'offline' | 'signed-out' | 'forbidden' | 'not-found' | 'server' };

export interface DataTableViewProps<T extends RowData, P extends Page<T>> {
  label: string;
  columns: Column<T>[];
  spec: ListSpec;
  controls: ListControls;
  status: TableStatus;
  data: P | undefined;
  rowId: (row: T) => string;
  facets?: Facet<P>[] | undefined;
  dates?: boolean | undefined;
  searchPlaceholder?: string | undefined;
  /** False for a list with nothing to search (payout lines). */
  search?: boolean | undefined;
  /** A row drawn as a card on a phone. Without one, the table scrolls sideways. */
  card?: ((row: T) => ReactNode) | undefined;
  /**
   * A row drawn as a tile, for a list that reads best as pictures (shorts'
   * posters). With one, the View menu offers Grid and Table; the grid is the
   * default, and the choice is kept in this browser.
   */
  tile?: ((row: T) => ReactNode) | undefined;
  /** The grid's columns, as classes. */
  tileGrid?: string | undefined;
  /** The skeleton tile while loading, in the tile's own shape. */
  tileSkeleton?: ReactNode;
  layout?: Layout | undefined;
  onLayout?: ((l: Layout) => void) | undefined;
  onRow?: ((row: T) => void) | undefined;
  /** Nothing in the list at all, before any filter. */
  empty: { title: string; body: string; action?: ReactNode; view?: ReactNode };
  /** Above the toolbar: a summary drawn from the page (an average, totals). */
  above?: ((page: P | undefined) => ReactNode) | undefined;
  /** At the toolbar's end, before the view menu: an export, a "new" button. */
  toolbarEnd?: ReactNode;
  hidden: Record<string, boolean>;
  onHidden: (hidden: Record<string, boolean>) => void;
  density: Density;
  onDensity: (d: Density) => void;
  onRetry?: (() => void) | undefined;
  signInHref?: string | undefined;
  t?: Partial<TableStrings> | undefined;
}

export function DataTableView<T extends RowData, P extends Page<T>>(props: DataTableViewProps<T, P>) {
  const t: TableStrings = { ...tableStrings, ...props.t };
  const { controls, status, data, columns, spec } = props;
  const { state } = controls;
  const rows = (data?.items ?? []);

  const visibility = Object.fromEntries(columns.map((c) => [c.id, !props.hidden[c.id]]));
  const table = useTable<typeof FEATURES, T>({
    features: FEATURES,
    data: rows,
    columns,
    getRowId: (row) => props.rowId(row),
    manualPagination: true,
    manualSorting: true,
    rowCount: data?.total ?? 0,
    state: {
      pagination: { pageIndex: state.page - 1, pageSize: state.pageSize },
      sorting: state.sort ? [{ id: state.sort.id, desc: state.sort.desc }] : [],
      columnVisibility: visibility,
    },
  });
  const visible = table.getVisibleLeafColumns();
  const filtered = isFiltered(state) || Boolean(state.filters['from']);
  const facetValues = (name: string) => state.filters[name] ?? [];
  const compact = props.density === 'compact';

  const nextSort = (id: string): SortState | null => {
    const def = spec.defaultSort ?? null;
    if (state.sort?.id !== id) return { id, desc: true };
    if (state.sort.desc) return { id, desc: false };
    return def && def.id !== id ? def : null;
  };

  const toolbar = (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between" data-part="toolbar">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        {props.search === false ? null : <SearchBox value={controls.typed} onChange={controls.setTyped} placeholder={props.searchPlaceholder ?? t.search} t={t} />}
        {props.facets?.map((f) => (
          <FacetFilter
            key={f.name}
            name={f.name}
            title={f.title}
            options={f.options}
            selected={facetValues(f.name)}
            counts={data && f.counts ? f.counts(data) : undefined}
            onChange={(values) => controls.setFilter(f.name, values)}
            t={t}
          />
        ))}
        {props.dates ? (
          <DateFilter
            from={state.filters['from']?.[0]}
            to={state.filters['to']?.[0]}
            onChange={(from, to) => controls.setFilters({ from: from ? [from] : [], to: to ? [to] : [] })}
            t={t}
          />
        ) : null}
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={controls.clear} data-part="reset">
            {t.reset}
            <RotateCcw aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        {props.toolbarEnd}
        <ViewMenu
          columns={columns.filter((c) => c.enableHiding !== false).map((c) => ({ id: c.id, label: c.header }))}
          hidden={props.hidden}
          onToggle={(id, show) => props.onHidden({ ...props.hidden, [id]: !show })}
          density={props.density}
          onDensity={props.onDensity}
          layout={props.tile ? (props.layout ?? 'grid') : undefined}
          onLayout={props.tile ? props.onLayout : undefined}
          t={t}
        />
      </div>
    </div>
  );

  const panel = (icon: ReactNode, title: string, body: string, action?: ReactNode, kind?: string) => (
    <div className="grid place-items-center gap-3 px-6 py-16 text-center" data-state={kind}>
      <span className="grid size-14 place-items-center rounded-full bg-accent text-primary [&_svg]:size-6" aria-hidden="true">
        {icon}
      </span>
      <p className="text-lg font-extrabold tracking-tight">{title}</p>
      <p className="max-w-sm text-[15px] text-muted-foreground">{body}</p>
      {action}
    </div>
  );

  let body: ReactNode = null;
  if (status.kind === 'error') {
    const e = status.error;
    body =
      e === 'offline'
        ? panel(<CloudOff />, t.offlineTitle, t.offlineBody, null, 'offline')
        : e === 'forbidden'
          ? panel(<Lock />, t.forbiddenTitle, t.forbiddenBody, null, 'no-permission')
          : e === 'signed-out'
            ? panel(
                <LogIn />,
                t.signedOutTitle,
                t.signedOutBody,
                props.signInHref ? (
                  <Button asChild size="sm">
                    <a href={props.signInHref}>{t.signIn}</a>
                  </Button>
                ) : null,
                'signed-out',
              )
            : panel(
                <TriangleAlert />,
                t.errorTitle,
                t.errorBody,
                props.onRetry ? (
                  <Button size="sm" variant="outline" onClick={props.onRetry}>
                    <RotateCcw aria-hidden="true" />
                    {t.retry}
                  </Button>
                ) : null,
                'error',
              );
  } else if (status.kind === 'ready' && rows.length === 0) {
    body = filtered
      ? panel(
          <SearchX />,
          t.filteredTitle,
          t.filteredBody,
          <Button size="sm" variant="outline" onClick={controls.clear}>
            <RotateCcw aria-hidden="true" />
            {t.reset}
          </Button>,
          'filtered',
        )
      : (props.empty.view ?? panel(<Inbox />, props.empty.title, props.empty.body, props.empty.action, 'empty'));
  }

  const loading = status.kind === 'loading';
  const updating = status.kind === 'ready' && status.updating;
  const skeletonRows = Math.min(state.pageSize, 8);
  const cell = cn('px-3 align-middle first:pl-5 last:pr-5', compact ? 'py-2' : 'py-3.5');

  return (
    <section aria-label={props.label} className="grid gap-4" data-table={props.label}>
      {props.above?.(data)}
      {toolbar}
      <div className="relative overflow-hidden rounded-card border bg-card shadow-soft">
        {updating ? (
          <motion.div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 z-10 h-0.5 origin-left bg-primary"
            initial={{ scaleX: 0.1, opacity: 1 }}
            animate={{ scaleX: [0.1, 0.7, 0.95], opacity: 1 }}
            transition={{ duration: 1.4, ease: 'easeOut' }}
          />
        ) : null}
        {body ??
          (props.tile && (props.layout ?? 'grid') === 'grid' ? (
            <ul
              className={cn('grid gap-4 p-4 transition-opacity sm:p-5', props.tileGrid ?? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4', updating && 'opacity-60')}
              aria-busy={loading || updating}
              data-layout="grid"
            >
              {loading
                ? Array.from({ length: Math.min(state.pageSize, 8) }, (_, i) => (
                    <li key={i} data-state="loading">
                      {props.tileSkeleton ?? <Skeleton className="aspect-[4/3] w-full rounded-[18px]" />}
                    </li>
                  ))
                : rows.map((r) => (
                    <motion.li
                      key={props.rowId(r)}
                      data-tile={props.rowId(r)}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                    >
                      {props.tile!(r)}
                    </motion.li>
                  ))}
            </ul>
          ) : (
          <>
            {/* The table: on a phone too when there is no card. */}
            <div className={cn('overflow-x-auto', props.card && 'hidden md:block')} aria-busy={loading || updating}>
              <table className={cn('w-full caption-bottom text-[15px] transition-opacity', updating && 'opacity-60')}>
                <caption className="sr-only">{loading ? t.loading : props.label}</caption>
                <thead className="border-b bg-muted/50">
                  {table.getHeaderGroups().map((group) => (
                    <tr key={group.id}>
                      {group.headers.map((header) => {
                        const col = columns.find((c) => c.id === header.column.id);
                        const sortable = header.column.id in spec.sorts;
                        const active = state.sort?.id === header.column.id;
                        return (
                          <th
                            key={header.id}
                            scope="col"
                            aria-sort={active ? (state.sort!.desc ? 'descending' : 'ascending') : undefined}
                            className={cn(
                              'h-11 whitespace-nowrap px-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground first:pl-5 last:pr-5',
                              col?.className,
                            )}
                          >
                            {sortable ? (
                              <button
                                type="button"
                                onClick={() => controls.setSort(nextSort(header.column.id))}
                                aria-label={t.sortBy(col?.header ?? header.column.id)}
                                data-sort={header.column.id}
                                className={cn(
                                  '-ml-2 inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 uppercase hover:bg-accent hover:text-foreground [&_svg]:size-3.5',
                                  active && 'text-foreground',
                                )}
                              >
                                {col?.header}
                                {active ? (
                                  state.sort!.desc ? (
                                    <ArrowDown aria-label={t.sortedDesc} className="text-primary" />
                                  ) : (
                                    <ArrowUp aria-label={t.sortedAsc} className="text-primary" />
                                  )
                                ) : (
                                  <ArrowUpDown aria-hidden="true" className="opacity-50" />
                                )}
                              </button>
                            ) : (
                              col?.header
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  ))}
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {loading
                    ? Array.from({ length: skeletonRows }, (_, i) => (
                        <tr key={i} className="border-b" data-state="loading">
                          {visible.map((c, j) => (
                            <td key={c.id} className={cell}>
                              <Skeleton className="h-4" width={j === 0 ? '70%' : `${45 + ((i * 7 + j * 13) % 40)}%`} />
                            </td>
                          ))}
                        </tr>
                      ))
                    : table.getRowModel().rows.map((row) => (
                        <tr
                          key={row.id}
                          data-row={row.id}
                          className={cn(
                            'border-b transition-colors hover:bg-muted/40',
                            props.onRow && 'cursor-pointer focus-visible:bg-accent focus-visible:outline-none',
                          )}
                          {...(props.onRow
                            ? {
                                tabIndex: 0,
                                onClick: () => props.onRow!(row.original),
                                onKeyDown: (e: React.KeyboardEvent) => {
                                  if (e.key === 'Enter') props.onRow!(row.original);
                                },
                              }
                            : {})}
                        >
                          {row.getVisibleCells().map((c) => (
                            <td key={c.id} className={cn(cell, columns.find((x) => x.id === c.column.id)?.className)}>
                              {flexRender(c.column.columnDef.cell, c.getContext())}
                            </td>
                          ))}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
            {/* A phone: the same rows as cards. */}
            {props.card ? (
              <ul className={cn('grid divide-y md:hidden', updating && 'opacity-60')} aria-busy={loading || updating}>
                {loading
                  ? Array.from({ length: 4 }, (_, i) => (
                      <li key={i} className="grid gap-2 p-4">
                        <Skeleton className="h-4" width="60%" />
                        <Skeleton className="h-3" width="90%" />
                        <Skeleton className="h-3" width="40%" />
                      </li>
                    ))
                  : rows.map((r) => (
                      <li key={props.rowId(r)} className="p-4" data-card={props.rowId(r)}>
                        {props.onRow ? (
                          // A div, not a button: a card may carry its own buttons (an order's next move).
                          <div
                            role="button"
                            tabIndex={0}
                            className="block w-full cursor-pointer text-left"
                            onClick={() => props.onRow!(r)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && e.target === e.currentTarget) props.onRow!(r);
                            }}
                          >
                            {props.card!(r)}
                          </div>
                        ) : (
                          props.card!(r)
                        )}
                      </li>
                    ))}
              </ul>
            ) : null}
          </>
          ))}
      </div>
      {status.kind === 'ready' && data && data.total > 0 ? (
        <Pager
          page={state.page}
          pageSize={state.pageSize}
          total={data.total}
          shown={rows.length}
          sizes={spec.pageSizes}
          onPage={(p) => {
            controls.setPage(p);
            if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onPageSize={controls.setPageSize}
          t={t}
        />
      ) : null}
    </section>
  );
}

export interface DataTableProps<T extends RowData, P extends Page<T>>
  extends Omit<DataTableViewProps<T, P>, 'controls' | 'status' | 'data' | 'hidden' | 'onHidden' | 'density' | 'onDensity' | 'onRetry' | 'layout' | 'onLayout'> {
  /** Names this table's saved view and its queries. */
  id: string;
  /** This site's route handler for the list. */
  url: string;
  /** Ask again every so often while the page says something is still changing. */
  refetchEvery?: ((page: P) => number | false) | undefined;
}

function Wired<T extends RowData, P extends Page<T>>({ id, url, refetchEvery, ...rest }: DataTableProps<T, P>) {
  const controls = useListState(rest.spec);
  const query = usePagedList<P>(id, url, rest.spec, controls.state, refetchEvery);
  const [layout, setLayout] = useStoredSetting<Layout>(`table:${id}:layout`, 'grid');
  const [hidden, setHidden] = useStoredSetting<Record<string, boolean>>(
    `table:${id}:hidden`,
    Object.fromEntries(rest.columns.filter((c) => c.hiddenByDefault).map((c) => [c.id, true])),
  );
  const [density, setDensity] = useStoredSetting<Density>(`table:${id}:density`, 'comfortable');
  const status: TableStatus =
    query.data !== undefined
      ? { kind: 'ready', updating: query.isPlaceholderData || (query.isFetching && !query.isError) }
      : query.isError
        ? { kind: 'error', error: query.error instanceof ListError ? query.error.kind : 'server' }
        : { kind: 'loading' };
  // A failed refetch over a page already shown: say so, rather than keep a stale page.
  const shown: TableStatus =
    query.isError && query.data !== undefined && !query.isFetching
      ? { kind: 'error', error: query.error instanceof ListError ? query.error.kind : 'server' }
      : status;
  return (
    <DataTableView<T, P>
      {...rest}
      controls={controls}
      status={shown}
      data={query.data}
      hidden={hidden}
      onHidden={setHidden}
      density={density}
      onDensity={setDensity}
      layout={layout}
      onLayout={setLayout}
      onRetry={() => void query.refetch()}
    />
  );
}

/**
 * The table, wired to the URL and the API. Suspends for the search params, as
 * Next asks; the fallback is the table's own loading state, so it does not pop in.
 */
export function DataTable<T extends RowData, P extends Page<T>>(props: DataTableProps<T, P>) {
  const { id: _id, url: _url, refetchEvery: _every, ...rest } = props;
  const fallback = (
    <DataTableView<T, P>
      {...rest}
      controls={fixedControls(firstPage(rest.spec))}
      status={{ kind: 'loading' }}
      data={undefined}
      hidden={{}}
      onHidden={() => undefined}
      density="comfortable"
      onDensity={() => undefined}
    />
  );
  return (
    <Suspense fallback={fallback}>
      <Wired<T, P> {...props} />
    </Suspense>
  );
}

/** A controls object for a fixed state: what a server render or a test hands the view. */
export function fixedControls(state: ListState): ListControls {
  const noop = () => undefined;
  return {
    state,
    typed: state.q,
    setTyped: noop,
    setPage: noop,
    setPageSize: noop,
    setSort: noop,
    setFilter: noop,
    setFilters: noop,
    clear: noop,
  };
}
