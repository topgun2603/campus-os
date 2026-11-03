import { cn } from '../lib/cn.ts';
import { Shimmer } from './motion.tsx';

/**
 * shadcn/ui Skeleton, breathing through Framer Motion instead of
 * `animate-pulse` (CLAUDE.md: motion is one vocabulary). Opacity only, so a
 * skeleton never moves and the page does not shift when data lands.
 */
export function Skeleton({ className, width }: { className?: string | undefined; width?: number | string }) {
  return <Shimmer className={cn('block rounded-md bg-muted', className)} {...(width === undefined ? {} : { width })} />;
}
