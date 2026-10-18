import { motion } from 'framer-motion';
import { useStrings } from '../i18n/context.js';
import {
  RECORD_CARD,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableWrapper,
} from '../ui/index.js';

/**
 * "Skeletons mirror the final layout, so nothing shifts when data lands."
 *
 * That is why the skeletons live beside the components they stand in for
 * rather than being drawn per screen: a grey box of the wrong height is worse
 * than a spinner, because the page settles under the reader's eye just as they
 * start to read it. `SkeletonRow` and `SkeletonKpi` are built from the same
 * class names and the same boxes as `DataRow` and `KpiCard`, so the two agree
 * by construction and keep agreeing when one of them changes.
 *
 * The pulse is Framer Motion like everything else that moves here, so the
 * single `MotionConfig reducedMotion="user"` in main.tsx stills it for anybody
 * who has asked for less movement - a shimmering page is a genuinely hostile
 * thing for some people, and a stationary grey block still says "loading".
 */
export function Skeleton({ width = '100%', height = 12 }: { width?: string | number; height?: number }) {
  return (
    <motion.span
      className="skeleton"
      aria-hidden="true"
      style={{ width, height }}
      animate={{ opacity: [0.55, 1, 0.55] }}
      transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
    />
  );
}

/**
 * The loading state of a list. Same 44px floor, same mark box.
 *
 * It used to borrow `.row` from the data row so the two could not drift; the
 * data row went with S1-WEB-30, because no screen had rendered one since the
 * tables arrived. What it stands in for now is a list of records in general -
 * the audit trail, the role cards - so it carries its own geometry.
 */
export function SkeletonRow() {
  return (
    <div
      className="row--skeleton flex min-h-[var(--ais-layout-touch-target)] cursor-default items-center gap-[var(--ais-space-base)] rounded-card border border-border bg-card px-[var(--ais-space-base)] py-[var(--ais-space-tight)]"
      aria-hidden="true"
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-chip bg-background">
        <Skeleton width={16} height={10} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[var(--ais-space-tight)]">
        <Skeleton width="42%" height={13} />
        <Skeleton width="26%" height={11} />
      </span>
    </div>
  );
}

/**
 * The loading state of a table, which is not a stack of data rows.
 *
 * A list of SkeletonRow was standing in for the student table, and it read as
 * six rounded boxes each with its own bottom border - a shape the table does
 * not have. It also made every column vanish and reappear: the headers were
 * absent while loading and arrived with the data, so the whole page stepped
 * down as it landed, which is the exact thing the rule about mirroring exists
 * to prevent.
 *
 * The headers are real and final, so they do not move at all. Only the cells
 * are grey.
 */
export function SkeletonTable({
  columns,
  rows = 6,
}: {
  /** The same headers the table will draw, so the header row never shifts. */
  columns: readonly string[];
  rows?: number;
}) {
  return (
    // The same primitives DataTable draws itself out of, so the header band,
    // the hairlines and the row height are the loaded table's by construction
    // rather than by two files agreeing.
    <TableWrapper>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((header) => (
              <TableHead key={header} className="whitespace-nowrap" scope="col">
                {header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody aria-hidden="true">
          {Array.from({ length: rows }, (_, row) => (
            <TableRow key={row} className="h-[var(--ais-layout-touch-target)]">
              {columns.map((header, column) => (
                <TableCell key={header}>
                  {/* Uneven widths, because a column of identical bars
                      reads as a loading graphic rather than as text that
                      is about to arrive. */}
                  <Skeleton width={column === 0 ? '58%' : '34%'} height={12} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableWrapper>
  );
}

/**
 * The loading state of the same list drawn as cards.
 *
 * The card's own class string, imported rather than copied: the two agree by
 * construction and go on agreeing when one of them changes. The avatar's place
 * is the same circle at the same size, so the card does not change height when
 * the name arrives.
 */
export function SkeletonCards({ count = 8 }: { count?: number }) {
  return (
    <ul
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-[var(--ais-space-base)] p-0"
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="min-w-0">
          <article className={RECORD_CARD}>
            <span className="size-9 shrink-0 rounded-full border border-border bg-background" />
            <span className="flex min-w-0 flex-col gap-px">
              <Skeleton width="72%" height={13} />
              <Skeleton width="44%" height={11} />
            </span>
            <span className="col-span-full">
              <Skeleton width="38%" height={11} />
            </span>
          </article>
        </li>
      ))}
    </ul>
  );
}

/**
 * The loading state of a StatTile. Icon, metric, label, note - in their places.
 *
 * Mirrors `ui/stat.tsx` rather than the card this used to stand in for: the
 * tile leads with a tinted icon square, so a skeleton without one lets the
 * whole row of numbers shift sideways the moment the data lands, which is the
 * exact thing the mirroring rule exists to prevent.
 */
export function SkeletonKpi() {
  return (
    <div
      className="kpi--skeleton flex flex-col gap-3 rounded-card border border-border bg-card p-4 shadow-card"
      aria-hidden="true"
    >
      <div className="flex items-start gap-3">
        <span className="size-10 shrink-0 rounded-inner bg-muted" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton width="45%" height={26} />
          <Skeleton width="35%" height={13} />
          <Skeleton width="60%" height={11} />
        </span>
      </div>
    </div>
  );
}

/**
 * The one thing a screen must say out loud.
 *
 * The boxes above are hidden from a screen reader - a reader that announced
 * six grey rectangles would be describing the wait rather than reporting it.
 * This says it once, politely, and the screen puts it beside its skeletons.
 */
export function LoadingLabel({ children }: { children?: string }) {
  const t = useStrings();
  return (
    <span className="skeleton-label ais-type-meta" role="status" aria-live="polite">
      {children ?? t.states.loading}
    </span>
  );
}
