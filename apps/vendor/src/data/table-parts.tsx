'use client';

/**
 * The data-table kit's controls (S4-PUB-19), each a shadcn piece on the site
 * tokens: a faceted filter (a popover of checkboxes, each with how many rows
 * choosing it would leave), a date range, the view menu (columns and row
 * height) and the pager. Plain props in, callbacks out: none of them knows
 * about the URL or the query, so each renders on the server for a test.
 */
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CirclePlus,
  LayoutGrid,
  Rows2,
  Rows4,
  Search,
  Settings2,
  Table2,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { DateRange } from 'react-day-picker';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Calendar } from '../ui/calendar.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { lastPage, pageNumbers } from './list-state.ts';
import type { TableStrings } from './table-strings.ts';

// ------------------------------------------------------------ faceted filter

export interface FacetOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

export function FacetFilter({
  title,
  options,
  selected,
  counts,
  onChange,
  t,
  name,
}: {
  title: string;
  options: FacetOption[];
  selected: string[];
  /** How many rows each option would leave, when the API counts them. */
  counts?: Record<string, number> | undefined;
  onChange: (values: string[]) => void;
  t: TableStrings;
  name: string;
}) {
  const chosen = new Set(selected);
  const toggle = (v: string) => {
    const next = new Set(chosen);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(options.map((o) => o.value).filter((x) => next.has(x)));
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          data-facet={name}
          className={cn('border-dashed', chosen.size > 0 && 'border-solid border-primary/50 bg-accent/60')}
        >
          <CirclePlus aria-hidden="true" />
          {title}
          {chosen.size > 0 ? (
            <>
              <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
              {chosen.size > 2 ? (
                <span className="rounded-md bg-primary/10 px-1.5 text-xs font-bold text-primary">{t.selected(chosen.size)}</span>
              ) : (
                options
                  .filter((o) => chosen.has(o.value))
                  .map((o) => (
                    <span key={o.value} className="rounded-md bg-primary/10 px-1.5 text-xs font-bold text-primary">
                      {o.label}
                    </span>
                  ))
              )}
            </>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-1.5">
        <p className="px-2 pb-1.5 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</p>
        {options.length === 0 ? <p className="px-2 py-3 text-sm text-muted-foreground">{t.noOptions}</p> : null}
        <ul role="group" aria-label={title} className="grid">
          {options.map((o) => {
            const n = counts?.[o.value];
            return (
              <li key={o.value}>
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-sm hover:bg-accent',
                    n === 0 && !chosen.has(o.value) && 'opacity-55',
                  )}
                >
                  <Checkbox checked={chosen.has(o.value)} onCheckedChange={() => toggle(o.value)} data-option={o.value} />
                  {o.icon ? <span className="text-muted-foreground [&_svg]:size-4">{o.icon}</span> : null}
                  <span className="flex-1 font-medium">{o.label}</span>
                  {n !== undefined ? <span className="font-mono text-xs tabular-nums text-muted-foreground">{n}</span> : null}
                </label>
              </li>
            );
          })}
        </ul>
        {chosen.size > 0 ? (
          <>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full rounded-[10px] px-2 py-2 text-center text-sm font-semibold hover:bg-accent"
            >
              {t.clearFilter}
            </button>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- date range

const toDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
const short = (day: string): string =>
  toDate(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** One tap for the ranges a seller asks for most; Custom is the calendar beside them. */
const PRESETS: { label: string; range: (now: Date) => { from: string; to: string } }[] = [
  { label: 'Today', range: (n) => ({ from: toDay(n), to: toDay(n) }) },
  { label: 'Last 7 days', range: (n) => ({ from: toDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6)), to: toDay(n) }) },
  { label: 'Last 30 days', range: (n) => ({ from: toDay(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 29)), to: toDay(n) }) },
  { label: 'This month', range: (n) => ({ from: toDay(new Date(n.getFullYear(), n.getMonth(), 1)), to: toDay(n) }) },
  { label: 'Last month', range: (n) => ({ from: toDay(new Date(n.getFullYear(), n.getMonth() - 1, 1)), to: toDay(new Date(n.getFullYear(), n.getMonth(), 0)) }) },
  { label: 'This academic year', range: (n) => ({ from: toDay(new Date(n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1, 3, 1)), to: toDay(n) }) },
];

export function DateFilter({
  from,
  to,
  onChange,
  t,
}: {
  from: string | undefined;
  to: string | undefined;
  onChange: (from: string | null, to: string | null) => void;
  t: TableStrings;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<DateRange | undefined>();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 640px)');
    const set = () => setWide(q.matches);
    set();
    q.addEventListener('change', set);
    return () => q.removeEventListener('change', set);
  }, []);
  useEffect(() => {
    if (open) setPicked(from ? { from: toDate(from), to: toDate(to ?? from) } : undefined);
  }, [open, from, to]);
  const active = Boolean(from);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          data-facet="dates"
          className={cn('border-dashed', active && 'border-solid border-primary/50 bg-accent/60')}
        >
          <CalendarDays aria-hidden="true" />
          {active ? t.dateRange(short(from!), short(to ?? from!)) : t.dates}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <div className="flex flex-col sm:flex-row">
          <ul className="flex gap-1 overflow-x-auto border-b p-2 sm:w-40 sm:flex-col sm:border-b-0 sm:border-r" aria-label="Quick ranges">
            {PRESETS.map((p) => {
              const r = p.range(new Date());
              return (
                <li key={p.label}>
                  <button
                    type="button"
                    data-preset={p.label}
                    className="w-full whitespace-nowrap rounded-[10px] px-3 py-2 text-left text-[13px] font-medium hover:bg-accent"
                    onClick={() => {
                      onChange(r.from, r.to);
                      setOpen(false);
                    }}
                  >
                    {p.label}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="p-3">
            <p className="text-[13px] font-semibold">Custom range</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['From', 'To'] as const).map((label) => {
                const d = label === 'From' ? picked?.from : (picked?.to ?? picked?.from);
                return (
                  <div key={label} className="rounded-[10px] border bg-muted/60 px-3 py-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
                    <p className="text-[13px] font-semibold tabular-nums">{d ? short(toDay(d)) : 'Pick a day'}</p>
                  </div>
                );
              })}
            </div>
            <p className="mb-1 mt-2 text-[12px] text-muted-foreground">{t.datesHint}</p>
            <Calendar
              mode="range"
              numberOfMonths={wide ? 2 : 1}
              selected={picked}
              onSelect={setPicked}
              disabled={{ after: new Date() }}
              defaultMonth={picked?.from ?? new Date(new Date().getFullYear(), new Date().getMonth() - (wide ? 1 : 0), 1)}
            />
            <div className="mt-3 flex justify-end gap-2">
              {active ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onChange(null, null);
                    setOpen(false);
                  }}
                >
                  {t.datesClear}
                </Button>
              ) : null}
              <Button
                size="sm"
                disabled={!picked?.from}
                onClick={() => {
                  if (!picked?.from) return;
                  onChange(toDay(picked.from), toDay(picked.to ?? picked.from));
                  setOpen(false);
                }}
              >
                {t.datesApply}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ----------------------------------------------------------------- view menu

export type Density = 'comfortable' | 'compact';
export type Layout = 'table' | 'grid';

export function ViewMenu({
  columns,
  hidden,
  onToggle,
  density,
  onDensity,
  layout,
  onLayout,
  t,
}: {
  columns: { id: string; label: string }[];
  hidden: Record<string, boolean>;
  onToggle: (id: string, visible: boolean) => void;
  density: Density;
  onDensity: (d: Density) => void;
  /** Offered only when the page can draw both. */
  layout?: Layout | undefined;
  onLayout?: ((l: Layout) => void) | undefined;
  t: TableStrings;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-part="view-menu">
          <Settings2 aria-hidden="true" />
          {t.view}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1.5">
        {layout && onLayout ? (
          <>
            <p className="px-2 pb-1.5 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.layout}</p>
            <div role="radiogroup" aria-label={t.layout} className="grid grid-cols-2 gap-1 p-1">
              {(['grid', 'table'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={layout === l}
                  onClick={() => onLayout(l)}
                  data-layout={l}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-[10px] border px-2 py-2 text-xs font-semibold [&_svg]:size-4',
                    layout === l ? 'border-primary bg-accent text-primary' : 'border-transparent hover:bg-accent',
                  )}
                >
                  {l === 'grid' ? <LayoutGrid aria-hidden="true" /> : <Table2 aria-hidden="true" />}
                  {l === 'grid' ? t.layoutGrid : t.layoutTable}
                </button>
              ))}
            </div>
            <div className="my-1 h-px bg-border" />
          </>
        ) : null}
        {layout !== 'grid' && columns.length ? (
          <>
            <p className="px-2 pb-1.5 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.columns}</p>
            <ul className="grid">
              {columns.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-sm font-medium hover:bg-accent">
                    <Checkbox checked={!hidden[c.id]} onCheckedChange={(v) => onToggle(c.id, v === true)} data-column={c.id} />
                    {c.label}
                  </label>
                </li>
              ))}
            </ul>
            <div className="my-1 h-px bg-border" />
          </>
        ) : null}
        <p className="px-2 pb-1.5 pt-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.density}</p>
        <div role="radiogroup" aria-label={t.density} className="grid grid-cols-2 gap-1 p-1">
          {(['comfortable', 'compact'] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={density === d}
              onClick={() => onDensity(d)}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-[10px] border px-2 py-2 text-xs font-semibold [&_svg]:size-4',
                density === d ? 'border-primary bg-accent text-primary' : 'border-transparent hover:bg-accent',
              )}
            >
              {d === 'comfortable' ? <Rows2 aria-hidden="true" /> : <Rows4 aria-hidden="true" />}
              {d === 'comfortable' ? t.comfortable : t.compact}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// --------------------------------------------------------------------- pager

export function Pager({
  page,
  pageSize,
  total,
  shown,
  sizes,
  onPage,
  onPageSize,
  t,
}: {
  page: number;
  pageSize: number;
  total: number;
  shown: number;
  sizes: readonly number[];
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  t: TableStrings;
}) {
  const last = lastPage(total, pageSize);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = total === 0 ? 0 : from + shown - 1;
  const icon = 'size-9 [&_svg]:size-4';
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-1" data-part="pager">
      <p className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
        {t.showing(from, to, total)}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground" id="pager-rows">
            {t.rows}
          </span>
          <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
            <SelectTrigger aria-labelledby="pager-rows" className="h-9 min-w-[4.75rem] pl-3" data-part="page-size">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" className="min-w-[5rem]">
              {sizes.map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="hidden text-sm font-semibold tabular-nums sm:inline">{t.pageOf(page, last)}</span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className={cn(icon, 'hidden sm:inline-flex')} aria-label={t.first} disabled={page <= 1} onClick={() => onPage(1)}>
            <ChevronsLeft />
          </Button>
          <Button variant="outline" size="icon" className={icon} aria-label={t.previous} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft />
          </Button>
          <span className="hidden items-center gap-1 md:flex">
            {pageNumbers(page, last).map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} className="w-6 text-center text-sm text-muted-foreground" aria-hidden="true">
                  …
                </span>
              ) : (
                <Button
                  key={n}
                  variant={n === page ? 'default' : 'ghost'}
                  size="icon"
                  className={cn(icon, 'text-sm tabular-nums', n === page && 'shadow-none')}
                  aria-label={t.goTo(n)}
                  aria-current={n === page ? 'page' : undefined}
                  onClick={() => onPage(n)}
                >
                  {n}
                </Button>
              ),
            )}
          </span>
          <Button variant="outline" size="icon" className={icon} aria-label={t.next} disabled={page >= last} onClick={() => onPage(page + 1)}>
            <ChevronRight />
          </Button>
          <Button variant="outline" size="icon" className={cn(icon, 'hidden sm:inline-flex')} aria-label={t.last} disabled={page >= last} onClick={() => onPage(last)}>
            <ChevronsRight />
          </Button>
        </div>
      </div>
    </nav>
  );
}

/** The search box: an icon, the words, and a clear button once there are some. */
export function SearchBox({
  value,
  onChange,
  placeholder,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  t: TableStrings;
}) {
  return (
    <div className="relative w-full sm:w-72">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={t.search}
        data-part="search"
        className="h-9 w-full rounded-button border border-input bg-card pl-10 pr-9 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t.clearSearch}
          className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent [&_svg]:size-3.5"
        >
          <X />
        </button>
      ) : null}
    </div>
  );
}
