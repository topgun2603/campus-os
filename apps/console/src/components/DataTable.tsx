import {
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import type { ColumnDef, RowData } from '@tanstack/react-table';
import { Button } from './Button.js';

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

export interface DataTableProps<T extends RowData> {
  columns: Column<T>[];
  data: T[];
  /** A row is a hit target where a screen gives it somewhere to go. */
  onRow?: (row: T) => void;
  /** Read out for the whole table. Not optional: an unlabelled table is a shape. */
  label: string;
  pager?: Pager;
  sort?: Sort;
}

export function DataTable<T extends RowData>({
  columns,
  data,
  onRow,
  label,
  pager,
  sort,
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

  return (
    <div className="table-wrap">
      {/* Its own scroller: a wide table must scroll inside the content area
          rather than pushing the nav rail off the screen. */}
      <div className="table-scroll">
        <table className="table" aria-label={label}>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const heading = header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext());
                  const canSort = sort?.sortable.includes(header.column.id) ?? false;
                  const active = canSort && sort?.by === header.column.id;

                  return (
                    <th
                      key={header.id}
                      className="ais-type-section-label"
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
                          className={`table-sort${active ? ' table-sort--on' : ''}`}
                          onClick={() =>
                            sort.onSort(header.column.id, active ? !sort.descending : false)
                          }
                        >
                          {heading}
                          <span className="table-arrow" aria-hidden="true">
                            {active ? (sort.descending ? '↓' : '↑') : '↕'}
                          </span>
                        </button>
                      ) : (
                        heading
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className={onRow ? 'table-row table-row--go' : 'table-row'}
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
                  <td key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pager ? <Pagination pager={pager} shown={data.length} /> : null}
    </div>
  );
}

function Pagination({ pager, shown }: { pager: Pager; shown: number }) {
  if (pager.kind === 'more') {
    // Nothing at all when there is no more. A disabled "show older" at the
    // bottom of a trail is a control that exists to be greyed out.
    if (!pager.hasMore) return null;
    return (
      <div className="table-pager">
        <Button variant="secondary" onClick={pager.onMore}>
          {pager.label ?? 'Show older'}
        </Button>
      </div>
    );
  }

  const last = Math.max(1, Math.ceil(pager.total / pager.pageSize));
  const from = (pager.page - 1) * pager.pageSize + 1;
  const to = from + shown - 1;

  return (
    <nav className="table-pager" aria-label="Pages">
      <button
        type="button"
        className="table-step"
        onClick={() => pager.onPage(pager.page - 1)}
        disabled={pager.page <= 1}
      >
        ‹ Previous
      </button>
      {/*
        The count is of everything that matches, not of what fitted here. The
        server does the filtering, so this is the honest number - and it is the
        one somebody checks against the register in their hand.
      */}
      <span className="table-where ais-type-meta">
        {pager.total === 0 ? 'Nothing to show' : `${from}–${to} of ${pager.total}`}
      </span>
      <button
        type="button"
        className="table-step"
        onClick={() => pager.onPage(pager.page + 1)}
        disabled={pager.page >= last}
      >
        Next ›
      </button>
    </nav>
  );
}
