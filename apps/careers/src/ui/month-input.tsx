'use client';

/**
 * A month and a year, picked from two lists, handed back as 'YYYY-MM' (the
 * API's month) or null while either half is missing. Two selects rather than
 * <input type="month">: the native one has no picker in Safari and a desktop
 * Firefox, and a teacher on a phone should see the same control everywhere.
 */
import { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select.tsx';
import { cn } from '../lib/cn.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

const split = (v: string | null): { m: string; y: string } => {
  const hit = v ? /^(\d{4})-(\d{2})$/.exec(v) : null;
  return hit ? { y: hit[1] as string, m: hit[2] as string } : { m: '', y: '' };
};

export function MonthInput({
  label,
  value,
  onChange,
  disabled,
  invalid,
  maxYear = new Date().getUTCFullYear(),
  minYear = 1970,
  className,
}: {
  /** "Started", "Ended": what a screen reader calls the pair. */
  label: string;
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  invalid?: boolean | undefined;
  maxYear?: number;
  minYear?: number;
  className?: string;
}) {
  const [parts, setParts] = useState(() => split(value));
  // The parent clearing or setting the month (a current job has no end) wins over what was half-typed.
  useEffect(() => {
    if (value) setParts(split(value));
    else if (disabled) setParts({ m: '', y: '' });
  }, [value, disabled]);

  const pick = (next: { m: string; y: string }) => {
    setParts(next);
    onChange(next.m && next.y ? `${next.y}-${next.m}` : null);
  };
  const years = Array.from({ length: Math.max(0, maxYear - minYear + 1) }, (_, i) => String(maxYear - i));
  const trigger = cn('h-11 w-full min-w-0', invalid && 'border-destructive');

  return (
    <div role="group" aria-label={label} className={cn('grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2', disabled && 'opacity-55', className)}>
      <Select value={parts.m} onValueChange={(m) => pick({ ...parts, m })} disabled={disabled ?? false}>
        <SelectTrigger aria-label={`${label}: month`} aria-invalid={invalid || undefined} className={trigger}>
          <SelectValue placeholder="Month" />
        </SelectTrigger>
        <SelectContent>
          {MONTHS.map((name, i) => (
            <SelectItem key={name} value={String(i + 1).padStart(2, '0')}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={parts.y} onValueChange={(y) => pick({ ...parts, y })} disabled={disabled ?? false}>
        <SelectTrigger aria-label={`${label}: year`} aria-invalid={invalid || undefined} className={trigger}>
          <SelectValue placeholder="Year" />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {years.map((y) => (
            <SelectItem key={y} value={y}>
              {y}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
