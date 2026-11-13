import {
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import type { ColumnDef, RowData } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { Button } from './button.js';
import { Select } from './select.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableWrapper } from './table.js';
import { cn } from '../lib/cn.js';

/*
 * TanStack Table v9 registers features explicitly rather than shipping them
 * all. Paging and sorting are registered; filtering is not, because a search
 * box that filtered the page it holds would search ten students out of
 * nineteen hundred.
 *
 * Sorting is registered but the sort itself is still the server's - see
 * `sort` below. What the feature gives us is the header's state: which column,
 * which direction, and the aria the header has to carry.
 */
const FEATURES = tableFeatures({ rowPaginationFeature, rowSortingFeature });

/**
 * Every list in the console.
 *
 * The student list and the audit trail each grew their own pager and their own
 * row rendering, and the register, the dashboard and the roles screen were
 * about to grow more. TanStack Table is headless, so the design system still
 * owns every pixel here - what it owns is the row model, the column
 * definitions and the pagination state, which is the part that was otherwise
 * copied per screen and drifted.
 *
 * Since S1-WEB-30 the pixels come from `src/ui`. The wrapper, the header cells
 * and the rows are the shadcn layer's own, so this table and any table written
 * straight against `ui/` cannot disagree about what a row looks like - which
 * was the whole reason the console had two component families.
 *
 * Paging is always the server's. `manualPagination` tells the table not to
 * slice anything: it holds one page and is told the total. A table that paged
 * the rows it already had would say "1-10 of 10" while a hundred and forty-six
 * students it never fetched sat behind it.
 *
 * Two shapes of pager, because the two endpoints page differently and
 * pretending otherwise would mean one of them lying. A roster is counted and
 * jumped around; an append-only trail is walked, and its "total" would be a
 * count over a partitioned table that changes while you read it.
 */
export type Pager =
  | {
      kind: 'pages';
      page: number;
      pageSize: number;
      /** Rows matching the current filters, not the size of the table. */
      total: number;
      onPage: (page: number) => void;
      /**
       * Offered only where changing it is meaningful.
       *
       * A register is read straight through and a roster of nineteen
       * hundred is not, so how many rows at a time is the reader's
       * choice on one and noise on the other. Omitted, no control is
       * drawn and nothing changes for the lists that already page.
       */
      onPageSize?: ((size: number) => void) | undefined;
      /** What to offer. `0` means every row, and is spelled as such. */
      sizes?: readonly number[] | undefined;
    }
  | {
      /**
       * Previous and Next with a page number and a rows-per-page choice, and
       * no total: the server pages by cursor, and a count over a trail that
       * grows while it is read would be wrong by the time it was drawn.
       */
      kind: 'cursor';
      pageSize: number;
      hasPrevious: boolean;
      hasNext: boolean;
      onPrevious: () => void;
      onNext: () => void;
      onPageSize: (size: number) => void;
      sizes: readonly number[];
      /** All the words, so the screen's language is the pager's. `page` is "Page 3". */
      labels: { previous: string; next: string; page: string; show: string };
    }
  | {
      kind: 'more';
      hasMore: boolean;
      onMore: () => void;
      /** What "older" means here: "Show older", "Show more". */
      label?: string;
    };

/**
 * A column, without a screen having to know which features this table has.
 *
 * v9's ColumnDef is parameterised by the feature set, so every screen would
 * otherwise import FEATURES to declare a column - and one of them would
 * eventually declare a different set and quietly get a different table.
 */
export type Column<T extends RowData> = ColumnDef<typeof FEATURES, T, unknown>;

/**
 * Which column the server is ordering by, and which way.
 *
 * Given rather than held, because the sort is the server's: a table that
 * sorted the rows it holds would order one page of ten and leave the other
 * hundred and forty-six students where they were, which looks exactly like a
 * sort and is not one.
 */
export interface Sort {
  /** A column id, or null for the server's own order. */
  by: string | null;
  descending: boolean;
  onSort: (by: string, descending: boolean) => void;
  /** Column ids the server can actually order by. Others are not offered. */
  sortable: readonly string[];
}

/**
 * How the same rows are drawn.
 *
 * Not a different component. TanStack Table is headless - it owns the row
 * model, the pagination state and the sorting state, and has no opinion about
 * whether that ends up as `<tr>`s or as cards. Building a grid beside this one
 * would mean a second thing that knows how this list pages, and the two would
 * disagree the first time either changed.
 */
export type DataView = 'table' | 'grid';

export interface DataTableProps<T extends RowData> {
  columns: Column<T>[];
  data: T[];
  /** A row is a hit target where a screen gives it somewhere to go. */
  onRow?: (row: T) => void;
  /** Read out for the whole table. Not optional: an unlabelled table is a shape. */
  label: string;
  pager?: Pager;
  sort?: Sort;
  /** Defaults to the table. */
  view?: DataView;
  /**
   * A word describing this row's state, put on the element as
   * `data-tone` for the screen's own stylesheet to pick up.
   *
   * For lists where the rows are not all alike and the difference is the
   * point - a register where three children out of forty are absent, and
   * finding those three by reading every row is the thing that makes it
   * a wall. The component assigns no meaning and no colour: it knows
   * only that a screen wants to tell its rows apart.
   */
  rowTone?: (row: T) => string | undefined;
  /**
   * `data-*` attributes for a table row, so a screen's rows keep the hooks
   * its tests and its own stylesheet already find them by.
   */
  rowData?: (row: T) => Record<`data-${string}`, string>;
  /**
   * Draws one row as a card. Required when `view` is 'grid'.
   *
   * The columns are still declared and still used for sorting, because a grid
   * that could not be ordered would be a worse list rather than a different
   * one.
   */
  card?: (row: T) => ReactNode;
  /** The narrowest a card may get before the grid wraps. Defaults to 232px. */
  cardMin?: string;
  /**
   * A control that sits on the card without being inside its button.
   *
   * Rendered as a sibling and positioned over the card's top-right corner,
   * because a button nested in a button is invalid HTML and the browser
   * silently splits the outer one in two.
   */
  cardAction?: (row: T) => ReactNode;
}

/** Wrapper, pager and any sort control, stacked on the design system's rhythm. */
const STACK = 'flex flex-col gap-[var(--cos-space-base)]';

export function DataTable<T extends RowData>({
  columns,
  data,
  onRow,
  label,
  pager,
  sort,
  view = 'table',
  card,
  rowTone,
  rowData,
  cardAction,
  cardMin,
}: DataTableProps<T>) {
  /*
   * Always given, never spread conditionally.
   *
   * A conditional spread makes the options object a union, and v9 infers the
   * row type from that object - so the table quietly widened to RowData and
   * every column definition stopped typechecking against the screen's own row.
   * A cursor-paged list is simply one page of everything it has.
   */
  const pagination =
    pager?.kind === 'pages'
      ? { pageIndex: pager.page - 1, pageSize: pager.pageSize, rowCount: pager.total }
      : { pageIndex: 0, pageSize: Math.max(1, data.length), rowCount: data.length };

  // The generics are given rather than inferred: inside a generic component
  // there is nothing concrete for v9 to infer T from, so it widens to RowData
  // and every column a screen defined stops typechecking.
  const table = useTable<typeof FEATURES, T>({
    features: FEATURES,
    data,
    columns,
    // The server has already paged. See the note above.
    manualPagination: true,
    // The server sorts too. Without this the table would re-order the page it
    // holds on top of the order the server already applied.
    manualSorting: true,
    rowCount: pagination.rowCount,
    state: {
      pagination: { pageIndex: pagination.pageIndex, pageSize: pagination.pageSize },
      sorting: sort?.by ? [{ id: sort.by, desc: sort.descending }] : [],
    },
  });

  if (view === 'grid') {
    // Same reasoning as Screen's missing skeleton: a grid with no card
    // renderer draws an empty box, which reads as a broken screen rather than
    // as a mistake in the call.
    if (!card) {
      throw new Error('A grid view needs a `card` renderer. Without one it draws nothing.');
    }

    return (
      <div className={STACK}>
        {sort ? <SortControl sort={sort} columns={table.getAllColumns()} /> : null}

        {/*
          A list, not a grid role. The cards are one column of records that
          happens to wrap; telling a screen reader it is a grid would promise
          two-dimensional navigation that does not work here.
        */}
        <ul
          className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-[var(--cos-space-base)] p-0"
          role="list"
          aria-label={label}
          {...(cardMin ? { style: { gridTemplateColumns: `repeat(auto-fill, minmax(${cardMin}, 1fr))` } } : {})}
        >
          {table.getRowModel().rows.map((row) => (
            <li key={row.id} className="relative min-w-0" {...rowData?.(row.original)} data-tone={rowTone?.(row.original)}>
              {onRow ? (
                <button
                  type="button"
                  className={cn(
                    // `group`, so the card inside can answer the hover on the
                    // whole target rather than only on itself.
                    // `h-full`, so a card with one more line in it does not
                    // leave the card beside it short: the button is what the
                    // grid stretches, and the card can only fill what it is
                    // given.
                    'group block h-full w-full rounded-card border-0 bg-transparent p-0 text-left',
                    'cursor-pointer focus-visible:outline-none focus-visible:ring-2',
                    'focus-visible:ring-ring focus-visible:ring-offset-2',
                    'focus-visible:ring-offset-background',
                  )}
                  onClick={() => onRow(row.original)}
                >
                  {card(row.original)}
                </button>
              ) : (
                card(row.original)
              )}
              {/*
                The card's own action, as a SIBLING of the card button rather
                than a child of it. A button inside a button is invalid HTML:
                the browser closes the outer one at the inner tag, so the card
                splits in two and the second half stops being clickable.
                Overlaying it keeps both as real buttons - the card one
                keyboard target, the action the next.
              */}
              {cardAction ? (
                <span className="absolute top-3 right-3 z-[1]">{cardAction(row.original)}</span>
              ) : null}
            </li>
          ))}
        </ul>

        {pager ? <Pagination pager={pager} shown={data.length} /> : null}
      </div>
    );
  }

  return (
    <div className={STACK}>
      {/* Its own scroller: a wide table must scroll inside the content area
          rather than pushing the nav rail off the screen. */}
      <TableWrapper>
        <Table aria-label={label}>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const heading = header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext());
                  const canSort = sort?.sortable.includes(header.column.id) ?? false;
                  const active = canSort && sort?.by === header.column.id;

                  return (
                    <TableHead
                      key={header.id}
                      className="whitespace-nowrap"
                      scope="col"
                      // A screen reader is told the order as a property of the
                      // column, which is what aria-sort is for - not as a
                      // caret it cannot see.
                      aria-sort={
                        active ? (sort?.descending ? 'descending' : 'ascending') : undefined
                      }
                    >
                      {canSort && sort ? (
                        <button
                          type="button"
                          className={cn(
                            // The header's own type, restated: a <button> does
                            // not inherit the font the <th> sets, so a sortable
                            // column would otherwise be set in the browser's
                            // default face beside columns that are not.
                            'inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0',
                            'text-label font-bold uppercase tracking-label',
                            'focus-visible:rounded-chip focus-visible:outline-none',
                            'focus-visible:ring-2 focus-visible:ring-ring',
                            active ? 'text-foreground' : 'text-inherit hover:text-foreground',
                          )}
                          onClick={() =>
                            sort.onSort(header.column.id, active ? !sort.descending : false)
                          }
                        >
                          {heading}
                          {/* Present on every sortable column, not only the
                              sorted one: a control that appears on hover is a
                              control nobody knows is there. */}
                          <span
                            className={
                              active ? 'text-primary' : 'text-[var(--cos-color-text-disabled)]'
                            }
                            aria-hidden="true"
                          >
                            {active ? (sort.descending ? '↓' : '↑') : '↕'}
                          </span>
                        </button>
                      ) : (
                        heading
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                // The 44px floor, on the row rather than on a control inside
                // it: the whole row is the hit target, which is the design
                // system's mobile rule as well as its data-row rule.
                className={cn(
                  'h-[var(--cos-layout-touch-target)] text-[var(--cos-color-text-secondary)]',
                  // Inset, because a ring drawn outside a table row is clipped
                  // by the wrapper that scrolls it.
                  'focus-visible:outline focus-visible:outline-2',
                  'focus-visible:-outline-offset-2 focus-visible:outline-ring',
                )}
                {...rowData?.(row.original)}
                data-tone={rowTone?.(row.original)}
                data-clickable={onRow ? 'true' : undefined}
                // The whole row is the target, as the design system says of a
                // data row - so the handler is on the row rather than on a
                // link inside the first cell.
                {...(onRow
                  ? {
                      onClick: () => onRow(row.original),
                      tabIndex: 0,
                      role: 'button',
                      onKeyDown: (event: React.KeyboardEvent) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onRow(row.original);
                        }
                      },
                    }
                  : {})}
              >
                {/* getAllCells, not getVisibleCells: hiding columns is its own
                    feature and this table does not register it. Every column a
                    screen defines is a column it means to show. */}
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableWrapper>

      {pager ? <Pagination pager={pager} shown={data.length} /> : null}
    </div>
  );
}

/**
 * Sorting for a view with no column headers to click.
 *
 * A grid loses the one control a table gets for free, and dropping sorting
 * along with the headers would make the grid a worse list rather than a
 * different one. It drives the same Sort the headers do, so switching views
 * keeps the order.
 *
 * The label comes from the column's own header when that is a string. A
 * header can be any renderer, and rendering one into the dropdown is not
 * possible - so the id is the fallback, which is at least the word the API
 * orders by.
 */
function SortControl({
  sort,
  columns,
}: {
  sort: Sort;
  columns: { id: string; columnDef: { header?: unknown } }[];
}) {
  const offered = columns.filter((c) => sort.sortable.includes(c.id));
  if (offered.length === 0) return null;

  const labelOf = (column: (typeof offered)[number]): string =>
    typeof column.columnDef.header === 'string' ? column.columnDef.header : column.id;

  const current = sort.by ?? '';

  return (
    <div className="flex items-center gap-[var(--cos-space-tight)]">
      <label className="flex items-center gap-1.5 text-muted-foreground">
        <span className="text-label font-bold uppercase tracking-label">Sort by</span>
        <Select
          label="Sort by"
          className="h-8 w-auto px-2 text-xs"
          value={current}
          // Empty is the server's own order, which is what the table shows
          // before any header is clicked. It is only shown while it is the
          // state you are in: once a column is chosen there is no "unsort" on
          // the API, and an option that does nothing is the filter chip
          // problem again.
          placeholder="Default"
          onChange={(id) => {
            if (id) sort.onSort(id, sort.descending);
          }}
          options={offered.map((column) => ({ value: column.id, label: labelOf(column) }))}
        />
      </label>

      <button
        type="button"
        className={cn(CONTROL_FRAME, 'flex size-8 items-center justify-center')}
        onClick={() => sort.onSort(sort.by ?? (offered[0]?.id ?? ''), !sort.descending)}
        aria-label={sort.descending ? 'Sort ascending' : 'Sort descending'}
        title={sort.descending ? 'Sort ascending' : 'Sort descending'}
      >
        <span aria-hidden="true">{sort.descending ? '↓' : '↑'}</span>
      </button>
    </div>
  );
}

/**
 * The frame the sort-direction button wears, beside the sort dropdown.
 *
 * It borrows the input's own border, radius and ring so the two read as one
 * control.
 */
const CONTROL_FRAME = cn(
  'cursor-pointer rounded-chip border border-input bg-card text-[var(--cos-color-text-secondary)]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background',
);

/**
 * Which page numbers to draw, and where the gaps go.
 *
 * Always the first and the last, always the current with one either side, and
 * an ellipsis for whatever is skipped. That gives a row of a fixed width - at
 * most seven entries - whether the list has four pages or four hundred, so the
 * pager does not reflow as somebody moves through it.
 *
 * `null` is a gap. A number that is not adjacent to its neighbour would be a
 * lie about what pressing it does.
 */
export function pageWindow(page: number, last: number): (number | null)[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);

  const wanted = new Set([1, last, page, page - 1, page + 1]);
  // Near either end the window would otherwise collapse to four entries and
  // the row would visibly shrink; these keep it the same width throughout.
  if (page <= 3) [2, 3, 4].forEach((n) => wanted.add(n));
  if (page >= last - 2) [last - 3, last - 2, last - 1].forEach((n) => wanted.add(n));

  const pages = [...wanted].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);

  const out: (number | null)[] = [];
  let previous = 0;
  for (const n of pages) {
    // A gap of exactly one is drawn as the number itself: "… 5 …" is wider
    // than the page it hides.
    if (n - previous === 2) out.push(previous + 1);
    else if (n - previous > 2) out.push(null);
    out.push(n);
    previous = n;
  }
  return out;
}

/**
 * Exported, so a list that is not a table still pages the same way.
 *
 * The comment at the top of this file is about the student list and the audit
 * trail each having grown their own pager. The students grid in S1-WEB-21 is
 * the third list and is not a table at all, so it takes this rather than
 * becoming the fourth.
 */
export function Pagination({ pager, shown }: { pager: Pager; shown: number }) {
  if (pager.kind === 'more') {
    // Nothing at all when there is no more. A disabled "show older" at the
    // bottom of a trail is a control that exists to be greyed out.
    if (!pager.hasMore) return null;
    return (
      <div className="flex items-center gap-[var(--cos-space-base)]">
        <Button variant="secondary" size="sm" onClick={pager.onMore}>
          {pager.label ?? 'Show older'}
        </Button>
      </div>
    );
  }

  if (pager.kind === 'cursor') {
    return (
      <nav className="flex flex-wrap items-center gap-[var(--cos-space-base)]" aria-label="Pages" data-part="cursor-pager">
        <Button variant="secondary" size="sm" onClick={pager.onPrevious} disabled={!pager.hasPrevious} data-part="previous">
          {pager.labels.previous}
        </Button>
        <span className="text-meta text-muted-foreground tabular-nums" data-part="page-number">
          {pager.labels.page}
        </span>
        <Button variant="secondary" size="sm" onClick={pager.onNext} disabled={!pager.hasNext} data-part="next">
          {pager.labels.next}
        </Button>
        <PageSize value={pager.pageSize} sizes={pager.sizes} onChange={pager.onPageSize} label={pager.labels.show} />
      </nav>
    );
  }

  // A page size of 0 is "everything", so there is exactly one page of it.
  const everything = pager.pageSize <= 0;
  const last = everything ? 1 : Math.max(1, Math.ceil(pager.total / pager.pageSize));
  const from = everything ? 1 : (pager.page - 1) * pager.pageSize + 1;
  const to = from + shown - 1;

  return (
    // Wrapping, because at 390px the row is wider than the phone and the page
    // size select was simply off the side of it.
    <nav
      className="flex flex-wrap items-center gap-[var(--cos-space-base)]"
      aria-label="Pages"
    >
      {/*
        The count is of everything that matches, not of what fitted here. The
        server does the filtering, so this is the honest number - and it is the
        one somebody checks against the register in their hand.

        Tabular, so the range does not jump about as the page changes.
      */}
      <span className="text-meta text-muted-foreground tabular-nums">
        {pager.total === 0
          ? 'Nothing to show'
          : everything
            ? `All ${pager.total}`
            : `${from}–${to} of ${pager.total}`}
      </span>

      <span className="flex flex-wrap items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={() => pager.onPage(pager.page - 1)}
          disabled={pager.page <= 1}
          aria-label="Previous page"
        >
          ‹
        </Button>

        {/*
          Numbered pages, with gaps.

          Two steppers alone tell a reader they are somewhere in a list and
          nothing else - not how far in, not how far is left, and there is no
          way to get to page nine except by pressing Next eight times. Numbers
          answer all three, and the window keeps the row a fixed width however
          many pages there are.
        */}
        {pageWindow(pager.page, last).map((entry, index) =>
          entry === null ? (
            // A gap, not a button. It is the only thing here that is not
            // somewhere you can go.
            <span
              key={`gap-${index}`}
              className="w-6 text-center text-meta text-muted-foreground"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <Button
              key={entry}
              variant={entry === pager.page ? 'secondary' : 'ghost'}
              size="icon"
              className={cn(
                'size-8 text-meta tabular-nums',
                entry === pager.page &&
                  'bg-[var(--cos-pill-selected-bg)] text-[var(--cos-pill-selected-ink)]',
              )}
              onClick={() => pager.onPage(entry)}
              aria-label={`Page ${entry}`}
              aria-current={entry === pager.page ? 'page' : undefined}
            >
              {entry}
            </Button>
          ),
        )}

        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={() => pager.onPage(pager.page + 1)}
          disabled={pager.page >= last}
          aria-label="Next page"
        >
          ›
        </Button>
      </span>

      {pager.onPageSize ? (
        <PageSize
          value={pager.pageSize}
          sizes={pager.sizes ?? [10, 25, 50, 0]}
          onChange={pager.onPageSize}
        />
      ) : null}
    </nav>
  );
}

/**
 * How many rows at a time.
 *
 * The Radix dropdown in a compact size, so it sits inside the pager beside
 * two small steppers without being the largest control in a row of the
 * smallest.
 *
 * Pushed to the far end: it is a setting, and the two steppers and the range
 * beside them are the navigation.
 */
function PageSize({
  value,
  sizes,
  onChange,
  label = 'Show',
}: {
  value: number;
  sizes: readonly number[];
  onChange: (size: number) => void;
  label?: string;
}) {
  return (
    <label className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
      <span className="text-meta">{label}</span>
      <Select
        label={label}
        className="h-8 w-auto px-2 text-xs"
        value={String(value)}
        onChange={(size) => onChange(Number(size))}
        options={sizes.map((size) => ({ value: String(size), label: size === 0 ? 'Everyone' : String(size) }))}
      />
    </label>
  );
}
