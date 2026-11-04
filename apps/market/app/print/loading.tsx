import { PageWrap } from '../../src/ui/parts';
import { Skeleton } from '../../src/ui/skeleton';

/** Mirrors the page: the job on one side, the shops on the other. */
export default function Loading() {
  return (
    <PageWrap className="py-5 sm:py-7">
      <div aria-busy="true" aria-label="Loading print shops">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="mt-2 h-4 w-80 max-w-full" />
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-7">
          <Skeleton className="h-[520px] rounded-2xl" />
          <div className="space-y-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-[84px] rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    </PageWrap>
  );
}
