import { GridSkeleton, PageWrap } from './parts.tsx';
import { Skeleton } from './skeleton.tsx';

/** A listing's shape while it loads: the title line, the facets, the grid. */
export function ListingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading products">
      <div className="border-b bg-card">
        <PageWrap className="space-y-2 py-3.5">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-24" />
        </PageWrap>
      </div>
      <PageWrap className="grid gap-5 py-4 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6">
        <Skeleton className="hidden h-[520px] rounded-2xl lg:block" />
        <GridSkeleton count={8} className="sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4" />
      </PageWrap>
    </div>
  );
}

/** The product page's shape: gallery left, buy box right. */
export function ProductSkeleton() {
  return (
    <PageWrap className="grid gap-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
      <Skeleton className="aspect-square w-full rounded-[20px]" />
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
