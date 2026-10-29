'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ComponentProps } from 'react';
import { DayPicker } from 'react-day-picker';
import { enIN } from 'react-day-picker/locale';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Calendar on react-day-picker 9, in the marketplace's tokens.
 * Weeks start on Monday, as an Indian calendar prints them.
 */
export function Calendar({ className, classNames, ...props }: ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      locale={enIN}
      weekStartsOn={1}
      showOutsideDays
      className={cn('select-none', className)}
      classNames={{
        months: 'relative flex flex-col gap-6 sm:flex-row',
        month: 'flex flex-col gap-3',
        month_caption: 'flex h-9 items-center justify-center',
        caption_label: 'text-[15px] font-extrabold tracking-tight',
        nav: 'absolute inset-x-0 top-0 z-10 flex h-9 items-center justify-between',
        button_previous:
          'inline-flex size-9 items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-30',
        button_next:
          'inline-flex size-9 items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-30',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-10 pb-1 text-center text-[12px] font-bold uppercase tracking-wide text-muted-foreground',
        week: 'mt-1 flex w-full',
        day: 'relative size-10 p-0 text-center text-sm [&:has([aria-selected])]:bg-secondary first:[&:has([aria-selected])]:rounded-l-full last:[&:has([aria-selected])]:rounded-r-full',
        day_button:
          'inline-flex size-10 items-center justify-center rounded-full font-semibold tabular-nums transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/40',
        range_start: 'rounded-l-full bg-secondary [&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary',
        range_end: 'rounded-r-full bg-secondary [&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary',
        range_middle: 'bg-secondary [&>button]:rounded-none [&>button]:text-secondary-foreground [&>button]:hover:bg-secondary',
        selected: '',
        today: '[&>button]:ring-2 [&>button]:ring-primary/30',
        outside: 'text-muted-foreground/50 aria-selected:text-muted-foreground',
        disabled: 'pointer-events-none text-muted-foreground/40',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? <ChevronLeft className="size-[18px]" aria-hidden="true" /> : <ChevronRight className="size-[18px]" aria-hidden="true" />,
      }}
      {...props}
    />
  );
}
