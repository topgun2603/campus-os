import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Calendar, dateToDay, dayToDate } from './calendar.js';
import { Popover } from './popover.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Date, date-and-time, time and month fields on shadcn (owner, 2026-11-01:
 * "some of the date pickers are not shadcn").
 *
 * Each is the design system's Input, which takes typing - a clerk keying in a
 * date of birth should not have to page back fourteen years - with a button
 * beside it that opens the shadcn Calendar, a list of times, or a month grid in
 * a Popover. They replace every native date, datetime-local, time and month
 * input, whose picker looks different in every browser and cannot be styled.
 *
 * Values are the same strings the native inputs gave, so no form changes:
 * YYYY-MM-DD, YYYY-MM-DDTHH:MM, HH:MM and YYYY-MM, '' for none. Typed text is
 * read in the Indian order (DD/MM/YYYY, 24-hour time) or as those ISO forms,
 * and shown back in the Indian order; text that is not yet a date is left as
 * typed and changes nothing until it is one.
 */
interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  id?: string | undefined;
  name?: string | undefined;
  'data-field'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  className?: string | undefined;
  /** The accessible name of the picker button; the field's own label names the input. */
  label?: string | undefined;
  locale?: string | undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');
const validDay = (y: number, m: number, d: number) => {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
};

/** DD/MM/YYYY (or -, .) or YYYY-MM-DD to YYYY-MM-DD; null when it is not a day. */
export function parseDay(text: string): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t))) [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else return null;
  return validDay(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** HH:MM (24-hour, or with am/pm) to HH:MM; null when it is not a time. */
export function parseTime(text: string): string | null {
  const hit = /^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i.exec(text.trim());
  if (!hit) return null;
  let h = Number(hit[1]);
  const m = Number(hit[2]);
  const half = hit[3]?.toLowerCase();
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === 'pm' ? 12 : 0);
  }
  return h <= 23 && m <= 59 ? `${pad(h)}:${pad(m)}` : null;
}

/** A day and a time, either order of the date, to YYYY-MM-DDTHH:MM. */
export function parseDateTime(text: string): string | null {
  const t = text.trim();
  const iso = /^(\d{4}-\d{1,2}-\d{1,2})T(\d{1,2}:\d{2})$/.exec(t);
  const parts = iso ? [iso[1]!, iso[2]!] : t.split(/[\s,]+(?=\d{1,2}[:.]\d{2})/);
  if (parts.length !== 2) return null;
  const day = parseDay(parts[0]!);
  const time = parseTime(parts[1]!);
  return day && time ? `${day}T${time}` : null;
}

/** MM/YYYY or YYYY-MM to YYYY-MM. */
export function parseMonth(text: string): string | null {
  const t = text.trim();
  let hit = /^(\d{4})-(\d{1,2})$/.exec(t);
  let y: number, m: number;
  if (hit) [y, m] = [Number(hit[1]), Number(hit[2])];
  else if ((hit = /^(\d{1,2})[/.-](\d{4})$/.exec(t))) [m, y] = [Number(hit[1]), Number(hit[2])];
  else return null;
  return m >= 1 && m <= 12 ? `${y}-${pad(m)}` : null;
}

const showDay = (day: string) => {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
};
const showDateTime = (v: string) => {
  const [day, time] = v.split('T');
  return day && time ? `${showDay(day)} ${time}` : '';
};
const showMonth = (v: string) => {
  const [y, m] = v.split('-');
  return `${m}/${y}`;
};

/**
 * The typed text and the value, kept apart: what the person is typing stays
 * as typed; a value that changes from outside (a calendar click, a reset)
 * rewrites the text.
 */
function useTyped(value: string, show: (v: string) => string, parse: (t: string) => string | null, onChange: (v: string) => void) {
  const [text, setText] = useState(() => (value ? show(value) : ''));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value ? show(value) : '');
    }
  }, [value, show]);
  return {
    text,
    type(next: string) {
      setText(next);
      if (next.trim() === '') {
        last.current = '';
        onChange('');
        return;
      }
      const parsed = parse(next);
      if (parsed && parsed !== last.current) {
        last.current = parsed;
        onChange(parsed);
      }
    },
    settle() {
      // Leaving the field: put back what the value is, so half-typed text does not linger.
      setText(last.current ? show(last.current) : '');
    },
    pick(next: string) {
      last.current = next;
      setText(next ? show(next) : '');
      onChange(next);
    },
  };
}

const SHELL =
  'flex h-9 w-full items-center rounded-chip border border-input bg-card shadow-card focus-within:ring-2 focus-within:ring-ring';
const TEXT = 'h-full min-w-0 flex-1 rounded-l-chip border-0 bg-transparent px-3 text-body text-foreground outline-none placeholder:text-[var(--cos-color-text-faint)] disabled:cursor-not-allowed';
const BUTTON =
  'flex h-full w-9 flex-none cursor-pointer items-center justify-center rounded-r-chip border-0 border-l border-input bg-transparent text-muted-foreground hover:bg-muted disabled:cursor-not-allowed';

function Shell({
  props,
  typed,
  icon,
  panel,
  panelClass,
  placeholder,
  inputMode,
}: {
  props: FieldProps;
  typed: ReturnType<typeof useTyped>;
  icon: React.ReactNode;
  panel: (close: () => void) => React.ReactNode;
  panelClass: string;
  placeholder: string;
  inputMode?: 'numeric' | 'text';
}) {
  const [open, setOpen] = useState(false);
  // The whole field is the popover's anchor, so the text keeps its width and
  // the panel opens under the field's left edge rather than under the icon.
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={props.label ?? placeholder}
      className={panelClass}
      trigger={(p) => (
        <span className={cn(SHELL, props.disabled && 'opacity-50', props.className)} data-part="date-input">
          <input
            type="text"
            className={TEXT}
            value={typed.text}
            placeholder={props.placeholder ?? placeholder}
            disabled={props.disabled}
            required={props.required}
            inputMode={inputMode ?? 'numeric'}
            autoComplete="off"
            {...(props.id ? { id: props.id } : {})}
            {...(props.name ? { name: props.name } : {})}
            {...(props['data-field'] ? { 'data-field': props['data-field'] } : {})}
            {...(props['aria-invalid'] ? { 'aria-invalid': true } : {})}
            {...(props['aria-describedby'] ? { 'aria-describedby': props['aria-describedby'] } : {})}
            onChange={(e) => typed.type(e.target.value)}
            onBlur={() => typed.settle()}
          />
          <button
            {...p}
            type="button"
            className={BUTTON}
            disabled={props.disabled}
            aria-label={props.label ?? placeholder}
            aria-haspopup="dialog"
            onClick={() => setOpen((o) => !o)}
          >
            {icon}
          </button>
        </span>
      )}
    >
      {panel(() => setOpen(false))}
    </Popover>
  );
}

/** Times a list offers, every `step` minutes. */
const slots = (step: number) => Array.from({ length: (24 * 60) / step }, (_, i) => `${pad(Math.floor((i * step) / 60))}:${pad((i * step) % 60)}`);

function TimeList({ value, step, onPick }: { value: string; step: number; onPick: (time: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"], [data-near="true"]')?.scrollIntoView({ block: 'center' });
  }, []);
  // Opens on the chosen time, or on the first slot at or after nine.
  const all = slots(step);
  const near = all.find((s) => s >= (value || '09:00')) ?? all[0];
  return (
    <div ref={list} className="flex max-h-64 flex-col gap-0.5 overflow-y-auto pr-1" role="listbox" aria-label="Time">
      {all.map((s) => (
        <button
          key={s}
          type="button"
          role="option"
          aria-selected={s === value}
          data-near={s === near ? 'true' : undefined}
          className={cn(
            'cursor-pointer rounded-chip border-0 px-3 py-1.5 text-left text-body tabular-nums',
            s === value ? 'bg-primary text-primary-foreground' : 'bg-transparent text-foreground hover:bg-muted',
          )}
          onClick={() => onPick(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}

export function DateInput(props: FieldProps & { min?: string | undefined; max?: string | undefined }) {
  const typed = useTyped(props.value, showDay, parseDay, props.onChange);
  const selected = props.value ? dayToDate(props.value) : undefined;
  const disabled = [
    ...(props.min ? [{ before: dayToDate(props.min) }] : []),
    ...(props.max ? [{ after: dayToDate(props.max) }] : []),
  ];
  return (
    <Shell
      props={props}
      typed={typed}
      placeholder="DD/MM/YYYY"
      panelClass="w-[19rem]"
      icon={<CalendarDays className="size-4" aria-hidden="true" />}
      panel={(close) => (
        <Calendar
          locale={props.locale ?? 'en'}
          {...(selected ? { selected, defaultMonth: selected } : {})}
          {...(disabled.length ? { disabled } : {})}
          onSelect={(date) => {
            typed.pick(date ? dateToDay(date) : '');
            close();
          }}
        />
      )}
    />
  );
}

export function TimeInput(props: FieldProps & { step?: number }) {
  const typed = useTyped(props.value, (v) => v, parseTime, props.onChange);
  return (
    <Shell
      props={props}
      typed={typed}
      placeholder="HH:MM"
      panelClass="w-40"
      icon={<Clock className="size-4" aria-hidden="true" />}
      panel={(close) => (
        <TimeList
          value={props.value}
          step={props.step ?? 15}
          onPick={(time) => {
            typed.pick(time);
            close();
          }}
        />
      )}
    />
  );
}

export function DateTimeInput(props: FieldProps & { min?: string | undefined }) {
  const typed = useTyped(props.value, showDateTime, parseDateTime, props.onChange);
  const [day, time] = props.value ? (props.value.split('T') as [string, string]) : ['', ''];
  const selected = day ? dayToDate(day) : undefined;
  return (
    <Shell
      props={props}
      typed={typed}
      placeholder="DD/MM/YYYY HH:MM"
      panelClass="w-[29rem]"
      inputMode="text"
      icon={<CalendarDays className="size-4" aria-hidden="true" />}
      panel={(close) => (
        <div className="flex gap-3">
          <Calendar
            locale={props.locale ?? 'en'}
            {...(selected ? { selected, defaultMonth: selected } : {})}
            {...(props.min ? { disabled: { before: dayToDate(props.min.slice(0, 10)) } } : {})}
            onSelect={(date) => {
              if (date) typed.pick(`${dateToDay(date)}T${time || '09:00'}`);
            }}
          />
          <div className="w-28 border-l border-border pl-3">
            <TimeList
              value={time}
              step={30}
              onPick={(t) => {
                typed.pick(`${day || dateToDay(new Date())}T${t}`);
                close();
              }}
            />
          </div>
        </div>
      )}
    />
  );
}

export function MonthInput(props: FieldProps & { locale?: string | undefined }) {
  const typed = useTyped(props.value, showMonth, parseMonth, props.onChange);
  const now = new Date();
  const [year, setYear] = useState(() => (props.value ? Number(props.value.slice(0, 4)) : now.getFullYear()));
  const names = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat(intlTag(props.locale), { month: 'short' }).format(new Date(2026, i, 1)),
  );
  return (
    <Shell
      props={props}
      typed={typed}
      placeholder="MM/YYYY"
      panelClass="w-64"
      icon={<CalendarDays className="size-4" aria-hidden="true" />}
      panel={(close) => (
        <div className="flex flex-col gap-2">
          <span className="flex items-center justify-between">
            <button type="button" className="flex size-8 cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent hover:bg-muted" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span className="text-body font-semibold tabular-nums">{year}</span>
            <button type="button" className="flex size-8 cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent hover:bg-muted" aria-label="Next year" onClick={() => setYear((y) => y + 1)}>
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {names.map((label, i) => {
              const v = `${year}-${pad(i + 1)}`;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={v === props.value}
                  className={cn(
                    'cursor-pointer rounded-chip border-0 px-2 py-2 text-body',
                    v === props.value ? 'bg-primary text-primary-foreground' : 'bg-transparent text-foreground hover:bg-muted',
                  )}
                  onClick={() => {
                    typed.pick(v);
                    close();
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    />
  );
}
