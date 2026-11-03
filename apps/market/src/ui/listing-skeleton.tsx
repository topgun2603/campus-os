import { GridSkeleton, PageWrap } from './parts.tsx';
import { Skeleton } from './skeleton.tsx';

/** A listing's shape while it loads: the title band, the facets, the grid. */
export function ListingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading products">
      <div className="border-b">
        <PageWrap className="space-y-3 py-12">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-14 w-72" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </PageWrap>
      </div>
      <PageWrap className="grid gap-12 py-10 lg:grid-cols-[240px_minmax(0,1fr)]">
        <div className="hidden space-y-3 lg:block">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
        <GridSkeleton count={6} className="xl:grid-cols-3" />
      </PageWrap>
    </div>
  );
}

/** The product page's shape: gallery left, buy box right. */
export function ProductSkeleton() {
  return (
    <PageWrap className="grid gap-12 py-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Skeleton className="aspect-[5/6] w-full rounded-[20px]" />
      <div className="space-y-4" aria-busy="true" aria-label="Loading product">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-12 w-11/12" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="mt-8 h-10 w-40" />
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-full" />
      </div>
    </PageWrap>
  );
}

export function OrdersSkeleton() {
  return (
    <PageWrap className="space-y-4 py-14">
      <Skeleton className="h-14 w-72" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full rounded-[20px]" />
      ))}
    </PageWrap>
  );
}
