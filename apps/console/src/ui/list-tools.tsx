import { useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from './input.js';
import { cn } from '../lib/cn.js';

/**
 * What every list that can grow is given (owner, 2026-11-02: "every table
 * like structure likely to grow needs pagination and filters"): a pager over
 * what matched, a search box, a row of filter pills, and a day range. Lifted
 * from the Schools page so the support desk, data requests and whatever comes
 * next page and filter the same way.
 */
export const PAGE_SIZES = [10, 25, 50] as const;

/** A page of what matched, and the pager DataTable walks it with. */
export function usePaged<T>(matching: T[]) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const last = Math.max(1, Math.ceil(matching.length / pageSize));
  // A search that leaves fewer pages pulls the reader back onto one that exists.
  const current = Math.min(page, last);
  return {
    shown: matching.slice((current - 1) * pageSize, current * pageSize),
    reset: () => setPage(1),
    pager: {
      kind: 'pages' as const,
      page: current,
      pageSize,
      total: matching.length,
      onPage: setPage,
      onPageSize: (size: number) => {
        setPageSize(size);
        setPage(1);
      },
      sizes: PAGE_SIZES,
    },
  };
}

/** A search box in a list's toolbar. */
export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="relative flex min-w-[220px] flex-1 items-center sm:max-w-sm">
      <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden="true" />
      <Input type="search" className="pl-9" value={value} placeholder={label} aria-label={label} data-part="search" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** One choice among a few, as pills. `data-filter` carries the value for tests and styles. */
export function FilterPills<K extends string>({
  value,
  options,
  onChange,
  label,
  attr = 'data-filter',
}: {
  value: K;
  options: readonly { key: K; label: string; count?: number }[];
  onChange: (k: K) => void;
  label: string;
  attr?: `data-${string}`;
}) {
  return (
    <span className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          {...{ [attr]: o.key }}
          className={cn(
            'rounded-full border px-3 py-1 text-meta font-semibold',
            value === o.key ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-muted-foreground hover:text-foreground',
          )}
          onClick={() => onChange(o.key)}
        >
          {o.label}
          {o.count !== undefined ? <span className="ml-1 tabular-nums opacity-80">{o.count}</span> : null}
        </button>
      ))}
    </span>
  );
}

/** The day an instant falls on in India, as YYYY-MM-DD. */
export const istDay = (iso: string): string => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Inside an inclusive day range, either end open. */
export const withinDays = (iso: string, from: string, to: string): boolean => {
  const d = istDay(iso);
  return (!from || d >= from) && (!to || d <= to);
};
