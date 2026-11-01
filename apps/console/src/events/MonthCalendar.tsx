import { createContext, useContext, useEffect, useRef } from 'react';
import type { DayProps } from 'react-day-picker';
import { Calendar, dateToDay, dayToDate, tintWash } from '../ui/index.js';
import type { DayButtonProps, Tint } from '../ui/index.js';
import { cn } from '../lib/cn.js';

/**
 * The big month: shadcn's Calendar with tall cells that carry what is on each
 * day as coloured chips (S4-WEB-27). Shared by Events and the School calendar,
 * so a holiday looks the same on both.
 *
 * The chip's colour says the type, never the status alone: a holiday is green,
 * a closure rose, an exam day purple, a published event blue and a draft
 * amber with a dashed edge, so a draft cannot be mistaken for a promise.
 * Clicking a day selects it; the screen shows its list beside the month.
 */
export interface DayChip {
  key: string;
  label: string;
  tint: Tint;
  /** A cancelled event: struck through, never hidden. */
  struck?: boolean;
  /** Not yet published: a dashed edge. */
  draft?: boolean;
  kind: 'event' | 'holiday';
}

const CHIPS = 3;

interface Ctx {
  month: string;
  today: string;
  chipsOn: (day: string) => readonly DayChip[];
  moreLabel: (n: number) => string;
}
const MonthContext = createContext<Ctx>({ month: '', today: '', chipsOn: () => [], moreLabel: () => '' });

function ChipsButton({ day, modifiers, children: _children, ...rest }: DayButtonProps) {
  const { month, today, chipsOn, moreLabel } = useContext(MonthContext);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);
  const iso = dateToDay(day.date);
  const chips = iso.slice(0, 7) === month ? chipsOn(iso) : [];
  return (
    <button ref={ref} {...rest}>
      <span
        className={cn(
          'flex size-7 items-center justify-center rounded-full text-body font-semibold',
          iso === today && 'bg-primary text-primary-foreground',
        )}
      >
        {day.date.getDate()}
      </span>
      {chips.slice(0, CHIPS).map((chip) => (
        <span
          key={chip.key}
          title={chip.label}
          data-chip={chip.kind}
          className={cn(
            'block w-full truncate rounded-chip px-1.5 py-0.5 text-meta font-semibold',
            tintWash({ tint: chip.tint }),
            chip.draft && 'border border-dashed border-current',
            chip.struck && 'line-through opacity-70',
          )}
        >
          {chip.label}
        </span>
      ))}
      {chips.length > CHIPS ? (
        <span className="text-meta text-muted-foreground" data-part="more">
          {moreLabel(chips.length - CHIPS)}
        </span>
      ) : null}
    </button>
  );
}

function ChipsDay({ day, modifiers, children, className, ...td }: DayProps) {
  const { month, today } = useContext(MonthContext);
  const iso = dateToDay(day.date);
  return (
    <td
      {...td}
      className={className}
      data-day={iso}
      data-in-month={iso.slice(0, 7) === month ? 'true' : 'false'}
      data-today={iso === today ? 'true' : 'false'}
      data-selected={modifiers.selected ? 'true' : undefined}
    >
      {children}
    </td>
  );
}

export function MonthCalendar({
  month,
  today,
  selected,
  onSelect,
  chipsOn,
  locale,
  moreLabel,
  className,
}: {
  /** YYYY-MM */
  month: string;
  today: string;
  selected: string | null;
  onSelect: (day: string) => void;
  chipsOn: (day: string) => readonly DayChip[];
  locale: string;
  moreLabel: (n: number) => string;
  className?: string;
}) {
  return (
    <MonthContext.Provider value={{ month, today, chipsOn, moreLabel }}>
    <div className={cn('w-full overflow-x-auto', className)} data-part="grid">
      <div className="min-w-[720px]">
        <Calendar
          large
          locale={locale}
          month={dayToDate(`${month}-01`)}
          onMonthChange={() => undefined}
          disableNavigation
          {...(selected ? { selected: dayToDate(selected) } : {})}
          onSelect={(date) => {
            if (date) onSelect(dateToDay(date));
          }}
          components={{
            DayButton: ChipsButton,
            Day: ChipsDay,
          }}
        />
      </div>
    </div>
    </MonthContext.Provider>
  );
}
