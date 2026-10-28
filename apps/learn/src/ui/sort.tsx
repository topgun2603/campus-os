'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select.tsx';

/**
 * The sort order, as a shadcn Select. Each choice is a URL the server built
 * (searchHref), so the result page stays a link someone can share; choosing
 * one goes there.
 */
export function SortSelect({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  return (
    <div className="flex items-center gap-2">
      <span className="hidden text-sm font-medium text-muted-foreground sm:inline" aria-hidden="true">
        {label}
      </span>
      <Select
        value={value}
        onValueChange={(v) => {
          const to = options.find((o) => o.value === v)?.href;
          if (to) window.location.assign(to);
        }}
      >
        <SelectTrigger aria-label={label} className="min-w-[11rem]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
