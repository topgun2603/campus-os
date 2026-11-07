import { forwardRef } from 'react';
import { cn } from '../lib/cn.js';
import { Button } from './button.js';
import type { ButtonProps } from './button.js';

/**
 * The data table.
 *
 * Density first: this is where a school spends its day, and the design system
 * is explicit that the dense screens stay calm. No zebra striping, one hairline
 * between rows, and the whole row is the hit target - which is also the mobile
 * rule, "a whole data row is the hit target".
 *
 * The wrapper scrolls, not the page. A wide table that widens the document is
 * how a console ends up with a horizontal scrollbar under the nav rail.
 */
export function TableWrapper({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return (
    <div
      className={cn(
        'w-full overflow-x-auto rounded-card border border-border bg-card shadow-card',
        className,
      )}
      {...props}
    />
  );
}

export const Table = forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <table
      ref={ref}
      className={cn('w-full border-collapse text-body', className)}
      {...props}
    />
  ),
);
Table.displayName = 'Table';

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>): React.ReactElement {
  return <thead className={cn('[&_tr]:border-b [&_tr]:border-border', className)} {...props} />;
}

export function TableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>): React.ReactElement {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement>): React.ReactElement {
  return (
    <tr
      className={cn(
        'border-b border-border transition-colors',
        'hover:bg-muted data-[clickable=true]:cursor-pointer',
        className,
      )}
      {...props}
    />
  );
}

/** The section-label type, as headers: upper case, wide-tracked, recessive. */
export function TableHead({
  className,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>): React.ReactElement {
  return (
    <th
      className={cn(
        'h-10 bg-muted px-4 text-left align-middle',
        // The section-label type. A column header is a standing label for
        // everything beneath it, which is what that type is for - unlike a
        // form field's label, which is read once and belongs in sentence case.
        'text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]',
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>): React.ReactElement {
  return <td className={cn('px-4 py-2.5 align-middle', className)} {...props} />;
}

/**
 * The row's own buttons, at its trailing edge (S4-WEB-20).
 *
 * The reference draws "View results" as a small outlined button in every row.
 * Outlined in the action colour rather than filled: a column of filled buttons
 * is a column of shouting, and the row itself is still the hit target - these
 * are for the second thing a row offers, not the first. `stopPropagation`, so
 * pressing one does not also open the row underneath it.
 */
export function RowActions({
  className,
  label,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { label: string }): React.ReactElement {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('flex items-center justify-end gap-1.5', className)}
      onClick={(event) => event.stopPropagation()}
      {...props}
    />
  );
}

/** One of them: the Button primitive, outlined and row-sized. */
export function RowAction(props: Omit<ButtonProps, 'variant' | 'size'>): React.ReactElement {
  return <Button variant="outline" size="xs" {...props} />;
}

/** The name-over-code pairing a roster row leads with. */
export function CellStack({
  title,
  meta,
  className,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <span className={cn('flex flex-col gap-0.5', className)}>
      <span className="text-row-title font-bold tracking-row-title">{title}</span>
      {/* Mono: "ids, codes, timestamps and section labels only." */}
      {meta ? <span className="font-mono text-meta text-muted-foreground">{meta}</span> : null}
    </span>
  );
}
