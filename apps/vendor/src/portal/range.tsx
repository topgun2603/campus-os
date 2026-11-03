'use client';

/**
 * The dashboard's period switch: 7, 30 and 90 days, and Custom - a calendar
 * with an explicit From and To, two months side by side on a wide screen and
 * one on a phone. Nothing after today can be picked. The highlight slides
 * between chips through Framer Motion.
 */
import { motion } from 'framer-motion';
import { CalendarDays } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Calendar } from '../ui/calendar.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx';
import { lastDays, toDay, type DayRange } from '../vendor/model.ts';

export type Period = '7d' | '30d' | '90d' | 'custom';

export const PERIODS: { id: Exclude<Period, 'custom'>; label: string; days: number }[] = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
];

export function rangeFor(period: Period, custom: DayRange | null, now = new Date()): DayRange {
  if (period === 'custom' && custom) return custom;
  return lastDays(PERIODS.find((p) => p.id === period)?.days ?? 30, now);
}

const toDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
export const shortDay = (day: string): string => toDate(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 720px)');
    const set = () => setWide(q.matches);
    set();
    q.addEventListener('change', set);
    return () => q.removeEventListener('change', set);
  }, []);
  return wide;
}

const chip = (on: boolean) =>
  cn(
    'relative inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[13px] font-semibold transition-colors',
    on ? 'text-ink' : 'text-muted-foreground hover:text-ink',
  );

export function PeriodSwitch({
  period,
  custom,
  onChange,
}: {
  period: Period;
  custom: DayRange | null;
  onChange: (period: Period, custom: DayRange | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<DateRange | undefined>();
  const wide = useWide();
  const today = new Date();
  useEffect(() => {
    if (open) setPicked(custom ? { from: toDate(custom.from), to: toDate(custom.to) } : undefined);
  }, [open, custom]);
  const from = picked?.from;
  const to = picked?.to ?? picked?.from;

  const Glide = () => (
    <motion.span layoutId="period-on" className="absolute inset-0 rounded-[9px] bg-card shadow-[0_1px_3px_rgb(23_12_51/0.12)]" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
  );

  return (
    <div role="radiogroup" aria-label="Period" className="inline-flex flex-wrap items-center gap-0.5 rounded-[12px] border bg-muted p-1">
      {PERIODS.map((p) => (
        <button key={p.id} type="button" role="radio" aria-checked={period === p.id} className={chip(period === p.id)} onClick={() => onChange(p.id, null)} data-period={p.id}>
          {period === p.id ? <Glide /> : null}
          <span className="relative">{p.label}</span>
        </button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" role="radio" aria-checked={period === 'custom'} className={chip(period === 'custom')} data-period="custom">
            {period === 'custom' ? <Glide /> : null}
            <CalendarDays className="relative size-3.5" aria-hidden="true" />
            <span className="relative">{period === 'custom' && custom ? `${shortDay(custom.from)} – ${shortDay(custom.to)}` : 'Custom'}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="p-4 sm:p-5">
          <p className="font-semibold tracking-[-0.01em]">Custom period</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              ['From', from],
              ['To', to],
            ].map(([label, d]) => (
              <div key={label as string} className="rounded-[12px] border bg-muted/60 px-3 py-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label as string}</p>
                <p className="text-[14px] font-semibold tabular">{d ? shortDay(toDay(d as Date)) : 'Pick a day'}</p>
              </div>
            ))}
          </div>
          <Calendar
            className="mt-3"
            mode="range"
            numberOfMonths={wide ? 2 : 1}
            defaultMonth={from ?? new Date(today.getFullYear(), today.getMonth() - (wide ? 1 : 0), 1)}
            selected={picked}
            onSelect={setPicked}
            disabled={{ after: today }}
            endMonth={today}
          />
          <div className="mt-4 flex justify-end gap-2 border-t pt-4">
            <Button variant="ghost" size="sm" onClick={() => setPicked(undefined)} disabled={!from}>
              Clear
            </Button>
            <Button
              size="sm"
              disabled={!from}
              onClick={() => {
                if (!from || !to) return;
                onChange('custom', { from: toDay(from), to: toDay(to) });
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
