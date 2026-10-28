import { motion } from 'framer-motion';
import { cn } from '../lib/cn.js';
import { Card } from './card.js';

/**
 * shadcn's Skeleton, on the tokens and on Framer (S4-WEB-20).
 *
 * A block in the muted surface that breathes. The breathing is opacity, which
 * MotionConfig does not still - but a skeleton that holds perfectly still
 * reads as a page that has frozen, which is the one thing a loading state must
 * not say, and opacity is not movement. Hidden from a screen reader: the
 * screen's own polite line says what is loading.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>): React.ReactElement {
  return (
    <motion.span
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('block rounded-chip bg-muted', className)}
      animate={{ opacity: [0.55, 1, 0.55] }}
      transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
      {...(props as object)}
    />
  );
}

/** A StatCard while its number is on the way: the same frame, tile and lines, so nothing moves when it lands. */
export function StatCardSkeleton(): React.ReactElement {
  return (
    <Card className="flex items-start gap-[var(--ais-space-base)]" aria-hidden="true" data-skeleton="stat-card">
      <Skeleton className="size-12 shrink-0 rounded-inner" />
      <span className="flex flex-1 flex-col gap-2 pt-0.5">
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-7 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </span>
    </Card>
  );
}

/** A ChartCard while its series is on the way: title, then a block the chart's own height. */
export function ChartCardSkeleton({ height = 200 }: { height?: number }): React.ReactElement {
  return (
    <Card className="flex flex-col gap-[var(--ais-space-base)]" aria-hidden="true" data-skeleton="chart-card">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="w-full rounded-inner" style={{ height }} />
    </Card>
  );
}
