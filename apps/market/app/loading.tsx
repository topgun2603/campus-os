import { GridSkeleton, PageWrap } from '../src/ui/parts';
import { Skeleton } from '../src/ui/skeleton';

/** The home page's shape while it loads: the hero split, then the grid. */
export default function Loading() {
  return (
    <PageWrap className="py-14">
      <div className="grid gap-10 lg:grid-cols-2" aria-busy="true" aria-label="Loading">
        <div className="space-y-4 pt-10">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-16 w-11/12" />
          <Skeleton className="h-16 w-3/4" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="mt-6 h-12 w-48 rounded-full" />
        </div>
        <Skeleton className="aspect-[5/5.2] w-full rounded-[28px]" />
      </div>
      <GridSkeleton className="mt-20" />
    </PageWrap>
  );
}
