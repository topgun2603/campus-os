import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { Calendar, dateToDay, dayToDate } from './calendar.js';
import { Popover } from './popover.js';
import { cn } from '../lib/cn.js';
import { useLanguage, useStrings } from '../i18n/context.js';

/**
 * A date field: a button that shows the chosen day and opens a Calendar in a
 * Popover (shadcn's DatePicker). It replaces every native date input, whose
 * picker looks different in each browser and cannot be styled.
 *
 * The value is the school's own YYYY-MM-DD string, '' for none. `clearLabel`
 * adds a way back to none for optional dates (an end date, a filter).
 */
export function DatePicker({
  id,
  label,
  value,
  onChange,
  placeholder,
  clearLabel,
  min,
  max,
  years,
  disabled = false,
  locale: localeProp,
  className,
}: {
  id?: string;
  /** The accessible name, which is also what the popover is called. */
  label: string;
  value: string;
  onChange: (day: string) => void;
  /** What the field says when empty. "Pick a date" unless given. */
  placeholder?: string;
  clearLabel?: string;
  min?: string;
  /** The last day that can be chosen: today, for a date that has happened. */
  max?: string;
  /** A month and year dropdown over these years, for a date far from today (a date of birth). */
  years?: { from: number; to: number };
  disabled?: boolean;
  locale?: string;
  className?: string;
}) {
  const t = useStrings();
  const language = useLanguage();
  const locale = localeProp ?? language?.locale ?? 'en';
  const [open, setOpen] = useState(false);
  const selected = value ? dayToDate(value) : undefined;
  const shown = selected
    ? new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(selected)
    : (placeholder ?? t.calendarsUi.pickDate);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={label}
      className="w-[19rem]"
      trigger={(props) => (
        <button
          {...props}
          {...(id ? { id } : {})}
          type="button"
          disabled={disabled}
          aria-label={`${label}: ${shown}`}
          aria-haspopup="dialog"
          data-part="date-picker"
          data-value={value}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-chip border border-input bg-card px-3',
            'text-left text-body shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'disabled:cursor-not-allowed disabled:opacity-50',
            !selected && 'text-[var(--ais-color-text-faint)]',
            className,
          )}
        >
          <span className="truncate">{shown}</span>
          <CalendarDays className="size-4 shrink-0 opacity-60" aria-hidden="true" />
        </button>
      )}
    >
      <Calendar
        // Choosing the day already chosen keeps it: emptying a field is the
        // clear button's job, never a side effect of a second tap.
        required
        locale={locale}
        {...(years ? { years } : {})}
        {...(selected ? { selected, defaultMonth: selected } : {})}
        {...(min || max
          ? {
              disabled: [
                ...(min ? [{ before: dayToDate(min) }] : []),
                ...(max ? [{ after: dayToDate(max) }] : []),
              ],
            }
          : {})}
        onSelect={(date) => {
          onChange(date ? dateToDay(date) : '');
          setOpen(false);
        }}
      />
      {clearLabel && value ? (
        <button
          type="button"
          className="mt-1 w-full rounded-chip px-2 py-1.5 text-meta font-semibold text-muted-foreground hover:bg-muted"
          data-action="clear-date"
          onClick={() => {
            onChange('');
            setOpen(false);
          }}
        >
          {clearLabel}
        </button>
      ) : null}
    </Popover>
  );
}
