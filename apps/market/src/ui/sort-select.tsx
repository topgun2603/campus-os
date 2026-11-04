'use client';

/** The sort: a shadcn Select whose choices are links, so it navigates like the facets. */
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { Sort } from '../market-api.ts';
import { SORT_LABEL } from '../labels.ts';
import { TopProgress } from './motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select.tsx';

export function SortSelect({ value, hrefs, nearAvailable = false }: { value: Sort; hrefs: Record<string, string>; nearAvailable?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <TopProgress busy={pending} />
      <span className="text-[13px] text-muted-foreground max-sm:sr-only" id="sort-label">
        Sort by
      </span>
      <Select value={value} onValueChange={(v) => start(() => router.push(hrefs[v] ?? '/search'))}>
        <SelectTrigger aria-labelledby="sort-label" className="h-9 w-auto min-w-[11rem] rounded-full text-[13px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {(Object.keys(SORT_LABEL) as Sort[]).filter((s) => s !== 'nearest' || nearAvailable).map((s) => (
            <SelectItem key={s} value={s}>
              {SORT_LABEL[s]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
