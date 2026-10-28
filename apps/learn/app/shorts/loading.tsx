/** One vertical frame, where the first short will be. */
export default function Loading() {
  return (
    <div className="flex h-[calc(100dvh-4.5rem)] items-center justify-center py-3" data-state="loading" aria-busy="true">
      <div className="h-full max-h-[880px] animate-pulse rounded-[28px] bg-muted [aspect-ratio:9/16]" />
    </div>
  );
}
