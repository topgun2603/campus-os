'use client';

/**
 * The Sales page's custom period (S4-PUB-07): a chip beside the ready-made
 * periods that opens a calendar, two months side by side on a wide screen and
 * one on a phone, to pick the first and last day. Nothing in the future can
 * be picked - there are no sales there yet. Applying hands the range up;
 * the page fetches it.
 *
 * Takes only plain strings, so a server-drawn skeleton can render it.
 */
import { CalendarDays, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { Button } from '../ui/button.tsx';
import { Calendar } from '../ui/calendar.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx';
import type { DayRange } from './sales-bff.ts';
import { chipClass } from './sales-chip.ts';

const toDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
const short = (d: Date): string => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 640px)');
    const set = () => setWide(q.matches);
    set();
    q.addEventListener('change', set);
    return () => q.removeEventListener('change', set);
  }, []);
  return wide;
}

export function RangePicker({
  active,
  range,
  busy,
  onApply,
  label,
  title,
  hint,
  pickedLabel,
  apply,
  clear,
}: {
  active: boolean;
  range: DayRange | null;
  busy?: boolean | undefined;
  onApply?: ((r: DayRange) => void) | undefined;
  label: string;
  title: string;
  hint: string;
  pickedLabel: string;
  apply: string;
  clear: string;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<DateRange | undefined>(undefined);
  const wide = useWide();
  const today = new Date();

  // Opening shows the range in force, or nothing picked yet.
  useEffect(() => {
    if (open) setPicked(range ? { from: toDate(range.from), to: toDate(range.to) } : undefined);
  }, [open, range]);

  const from = picked?.from;
  const to = picked?.to ?? picked?.from;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" role="radio" aria-checked={active} data-period="custom" disabled={busy} className={chipClass(active)}>
          <CalendarDays className="size-4" aria-hidden="true" />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent data-range-picker className="p-4 sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <p className="font-extrabold tracking-tight">{title}</p>
            <p className="text-[13px] text-muted-foreground">{hint}</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="-mr-1 -mt-1 rounded-full p-1.5 text-foreground/60 hover:bg-accent" aria-label={clear}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <Calendar
          mode="range"
          numberOfMonths={wide ? 2 : 1}
          defaultMonth={from ?? new Date(today.getFullYear(), today.getMonth() - (wide ? 1 : 0), 1)}
          selected={picked}
          onSelect={setPicked}
          disabled={{ after: today }}
          endMonth={today}
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-sm font-semibold tabular-nums" aria-live="polite">
            {from ? `${short(from)}${to && to.getTime() !== from.getTime() ? ` – ${short(to)}` : ''}` : pickedLabel}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPicked(undefined)} disabled={!from}>
              {clear}
            </Button>
            <Button
              size="sm"
              disabled={!from || !onApply}
              onClick={() => {
                if (!from || !to) return;
                onApply?.({ from: toDay(from), to: toDay(to) });
                setOpen(false);
              }}
            >
              {apply}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
