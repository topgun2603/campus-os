import { PageWrap } from '../../src/ui/parts';
import { Skeleton } from '../../src/ui/skeleton';

/** Mirrors the page: the title, the filters, the list and the map, so nothing shifts when they land. */
export default function Loading() {
  return (
    <PageWrap className="py-5 sm:py-7" >
      <div aria-busy="true" aria-label="Loading shops">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-2 h-4 w-48" />
        <Skeleton className="mt-4 h-11 w-full max-w-md rounded-xl" />
        <Skeleton className="mt-3 h-9 w-full max-w-xl rounded-full" />
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-lg:order-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[300px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-[280px] rounded-2xl sm:h-[360px] lg:h-[calc(100dvh-160px)]" />
        </div>
      </div>
    </PageWrap>
  );
}
