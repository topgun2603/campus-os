import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import type { ClassNames, CustomComponents, DayButtonProps, Matcher } from 'react-day-picker';
import { enIN, hi } from 'react-day-picker/locale';
import { cn } from '../lib/cn.js';

/**
 * The month calendar (shadcn's Calendar, on react-day-picker 9).
 *
 * Styled to the console's tokens through Tailwind names only. Two sizes: the
 * compact one a date picker opens, and `large`, the month a screen is built
 * around, whose cells are tall enough to carry event chips. Days are the
 * school's YYYY-MM-DD strings at the screen boundary; Date objects stop here.
 */
export const dayToDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

export const dateToDay = (date: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};

export interface CalendarProps {
  large?: boolean;
  /** hi or en: the language of the weekday names. */
  locale?: string;
  className?: string;
  classNames?: Partial<ClassNames>;
  month?: Date;
  defaultMonth?: Date;
  onMonthChange?: (month: Date) => void;
  disableNavigation?: boolean;
  selected?: Date;
  onSelect?: (date: Date | undefined) => void;
  disabled?: Matcher | Matcher[];
  components?: Partial<CustomComponents>;
}

export function Calendar({
  className,
  classNames,
  large = false,
  locale = 'en',
  components,
  selected,
  onSelect,
  disabled,
  month,
  defaultMonth,
  onMonthChange,
  disableNavigation,
}: CalendarProps) {
  return (
    <DayPicker
      mode="single"
      {...(selected ? { selected } : {})}
      {...(onSelect ? { onSelect } : {})}
      {...(disabled ? { disabled } : {})}
      {...(month ? { month } : {})}
      {...(defaultMonth ? { defaultMonth } : {})}
      {...(onMonthChange ? { onMonthChange } : {})}
      {...(disableNavigation ? { disableNavigation } : {})}
      showOutsideDays
      weekStartsOn={1}
      locale={locale === 'hi' ? hi : enIN}
      className={cn(large ? 'w-full' : 'p-1', className)}
      classNames={{
        root: 'w-full',
        months: 'relative flex flex-col gap-4',
        month: 'flex w-full flex-col gap-2',
        month_caption: cn('flex h-9 items-center justify-center', large && 'hidden'),
        caption_label: 'text-body font-semibold',
        nav: cn('absolute inset-x-0 top-0 flex items-center justify-between', large && 'hidden'),
        button_previous:
          'inline-flex size-9 items-center justify-center rounded-chip text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
        button_next:
          'inline-flex size-9 items-center justify-center rounded-chip text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
        month_grid: cn('w-full border-collapse', large && 'table-fixed'),
        weekdays: '',
        weekday: cn(
          'text-meta font-semibold text-muted-foreground',
          large ? 'pb-2 pl-2 text-left' : 'size-9 text-center font-normal',
        ),
        week: '',
        day: cn('p-0 align-top', large ? 'border border-border' : 'text-center'),
        day_button: cn(
          'relative flex w-full cursor-pointer items-start text-body outline-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          large
            ? 'min-h-[7.5rem] flex-col gap-1 p-2 text-left hover:bg-muted'
            : 'size-9 items-center justify-center rounded-chip hover:bg-muted',
        ),
        today: large ? '' : 'font-extrabold text-[var(--ais-tint-blue-ink)]',
        selected: large
          ? 'bg-[var(--ais-tint-blue-bg)]'
          : '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button:hover]:bg-primary',
        outside: 'text-[var(--ais-color-text-faint)] bg-[var(--ais-state-loading-bg)]',
        disabled: 'opacity-40',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />,
        // Which month is shown, as YYYY-MM, so a test or a screen can find it
        // without parsing the caption's words.
        Month: ({ calendarMonth, displayIndex: _displayIndex, ...props }) => (
          <div {...props} data-month={dateToDay(calendarMonth.date).slice(0, 7)} />
        ),
        ...components,
      }}
    />
  );
}

export type { DayButtonProps };
