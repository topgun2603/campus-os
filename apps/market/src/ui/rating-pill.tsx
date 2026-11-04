/** A rating as a buyer scans it: the number on green, and how many people said so. */
import { Star } from 'lucide-react';

export function RatingPill({ rating, count }: { rating: number; count?: number }) {
  // Nobody has rated it: say nothing rather than a zero.
  if (!rating) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px]">
      <span className="inline-flex items-center gap-0.5 rounded bg-success px-1.5 py-0.5 font-semibold tabular-nums text-white">
        <span className="sr-only">Rated </span>
        {rating.toFixed(1)} <Star className="size-2.5" fill="currentColor" strokeWidth={0} aria-hidden="true" />
      </span>
      {count !== undefined ? <span className="tabular-nums text-muted-foreground">({count.toLocaleString('en-IN')})</span> : null}
    </span>
  );
}
