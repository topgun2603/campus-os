'use client';

/**
 * Stars (S4-PUB-20): a rating drawn, and a rating picked. The picker is a
 * radio group - arrow keys move it, as a screen reader expects - and lights
 * the stars up to the one under the pointer, so choosing four looks like four
 * before it is chosen.
 */
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn.ts';

export function Stars({ value, size = 'sm', label }: { value: number; size?: 'xs' | 'sm' | 'md' | 'lg'; label?: string }) {
  const px = { xs: 'size-3.5', sm: 'size-4', md: 'size-5', lg: 'size-7' }[size];
  const full = Math.round(value * 2) / 2;
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={label ?? `${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const half = full === n - 0.5;
        return (
          <span key={n} className="relative inline-flex">
            <Star aria-hidden="true" className={cn(px, 'text-foreground/15')} fill="currentColor" strokeWidth={0} />
            {n <= full || half ? (
              <span className="absolute inset-0 overflow-hidden" style={half ? { width: '50%' } : undefined}>
                <Star aria-hidden="true" className={cn(px, 'text-cta drop-shadow-[0_1px_0_rgba(0,0,0,0.08)]')} fill="currentColor" strokeWidth={0} />
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

export function StarPicker({
  value,
  onChange,
  label,
  names,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
  /** What each star means, read out and shown under the stars: "Poor" ... "Excellent". */
  names: readonly [string, string, string, string, string];
  disabled?: boolean;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="grid justify-items-center gap-2">
      <div
        role="radiogroup"
        aria-label={label}
        className="flex items-center gap-1.5"
        onMouseLeave={() => setHover(0)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(Math.min(5, (value || 0) + 1));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(Math.max(1, (value || 2) - 1));
          }
        }}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <motion.button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} – ${names[n - 1]}`}
            tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
            disabled={disabled}
            data-star={n}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(0)}
            onClick={() => onChange(n)}
            whileHover={{ scale: 1.12 }}
            whileTap={{ scale: 0.9 }}
            className="rounded-full p-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
          >
            <Star
              aria-hidden="true"
              className={cn('size-9 transition-colors sm:size-10', n <= shown ? 'text-cta' : 'text-foreground/15')}
              fill="currentColor"
              strokeWidth={0}
            />
          </motion.button>
        ))}
      </div>
      <p className={cn('h-5 text-sm font-bold', shown ? 'text-foreground' : 'text-muted-foreground')} aria-hidden="true">
        {shown ? names[shown - 1] : ' '}
      </p>
    </div>
  );
}

/** The rating at a glance: the big number, its stars, and a bar per star. */
export function RatingBars({
  average,
  byStars,
  countLabel,
  onPick,
  picked,
}: {
  average: number | null;
  count: number;
  byStars: number[];
  countLabel: string;
  /** Tapping a bar filters to that star. */
  onPick?: (stars: number) => void;
  picked?: readonly number[];
}) {
  const most = Math.max(1, ...byStars);
  return (
    <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)]" data-part="rating-summary">
      <div className="grid justify-items-center gap-1.5 px-2 text-center sm:justify-items-start sm:text-left">
        <p className="text-5xl font-extrabold tabular-nums tracking-tight">{average === null ? '–' : average.toFixed(1)}</p>
        <Stars value={average ?? 0} size="md" />
        <p className="text-sm text-muted-foreground">{countLabel}</p>
      </div>
      <ul className="grid gap-1.5">
        {[5, 4, 3, 2, 1].map((s) => {
          const n = byStars[s - 1] ?? 0;
          const on = picked?.includes(s);
          const row = (
            <>
              <span className="inline-flex w-9 items-center gap-1 text-sm font-bold tabular-nums">
                {s}
                <Star aria-hidden="true" className="size-3.5 text-cta" fill="currentColor" strokeWidth={0} />
              </span>
              <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                <motion.span
                  className={cn('absolute inset-y-0 left-0 rounded-full', on ? 'bg-primary' : 'bg-cta')}
                  initial={{ width: 0 }}
                  animate={{ width: `${(n / most) * 100}%` }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                />
              </span>
              <span className="w-10 text-right text-sm tabular-nums text-muted-foreground">{n}</span>
            </>
          );
          return (
            <li key={s}>
              {onPick ? (
                <button
                  type="button"
                  onClick={() => onPick(s)}
                  aria-pressed={on}
                  disabled={n === 0 && !on}
                  data-bar={s}
                  className={cn('flex w-full items-center gap-3 rounded-[10px] px-2 py-1 transition-colors hover:bg-accent disabled:opacity-50', on && 'bg-accent')}
                >
                  {row}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-2 py-1">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
