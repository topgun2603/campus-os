import type { ReactNode } from 'react';
import { cva } from 'class-variance-authority';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import { Card } from './card.js';
import { tintCard, tintSolid } from './tint.js';
import type { Tint } from './tint.js';

/**
 * The reference look's stat card (S4-WEB-20): a tinted card, a solid icon
 * tile, one big number and a small line saying how it moved.
 *
 * Built on Card, with the tint as cva variants (ui/tint.ts), so it holds no
 * colour and no stylesheet of its own. Beside StatTile rather than replacing
 * it: StatTile is the dense tile the register and admissions draw several of
 * in a row; this is the dashboard's headline card, four across.
 *
 * `value: null` is a metric nothing measures yet. It reads "Unavailable", never
 * a zero and never a dash that could be mistaken for one: a principal who sees
 * "0 admissions" calls the office, and one who sees "Unavailable" knows the
 * product has not got there yet. The no-invented-numbers rule, held by the
 * type rather than by every caller remembering it.
 */
export interface StatDelta {
  /** Already formatted, and said in the school's words: "5.4% from last year". */
  readonly text: string;
  /**
   * Whether this is good news. Given rather than inferred from the sign,
   * because "-2 at-risk students" is good news and "+3 absences" is not.
   */
  readonly tone: 'good' | 'bad' | 'neutral';
  /** Which way the number moved, for the arrow. */
  readonly direction: 'up' | 'down' | 'flat';
}

const deltaLine = cva('flex items-center gap-1 text-meta font-semibold', {
  variants: {
    tone: {
      good: 'text-success',
      bad: 'text-destructive',
      neutral: 'text-muted-foreground',
    },
  },
});

export function StatCard({
  label,
  value,
  icon,
  tint,
  delta,
  note,
  className,
}: {
  label: string;
  /** Formatted for display. Null when nothing measures this yet. */
  value: string | null;
  icon: ReactNode;
  tint: Tint;
  delta?: StatDelta | null | undefined;
  /** A line under the number when there is no delta: its denominator, or its source. */
  note?: string | null | undefined;
  className?: string;
}) {
  const t = useStrings();
  const missing = value === null;
  const Arrow = delta?.direction === 'up' ? ArrowUpRight : delta?.direction === 'down' ? ArrowDownRight : Minus;

  return (
    <Card
      data-tint={tint}
      data-part="stat-card"
      className={cn('flex min-w-0 items-start gap-[var(--ais-space-base)]', tintCard({ tint }), className)}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-12 shrink-0 items-center justify-center rounded-inner shadow-raised [&_svg]:size-6',
          tintSolid({ tint }),
        )}
      >
        {icon}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-meta font-semibold text-muted-foreground">{label}</span>
        <span
          className={cn(
            'text-metric font-extrabold tabular-nums',
            missing && 'text-row-title text-[var(--ais-color-text-faint)]',
          )}
          data-part="stat-value"
        >
          {missing ? t.look.unavailable : value}
        </span>
        {missing ? (
          <span className="text-meta text-muted-foreground">{t.look.unavailableNote}</span>
        ) : delta ? (
          <span className={deltaLine({ tone: delta.tone })} data-tone={delta.tone}>
            <Arrow className="size-3.5" aria-hidden="true" />
            {delta.text}
          </span>
        ) : note ? (
          <span className="text-meta text-muted-foreground">{note}</span>
        ) : null}
      </span>
    </Card>
  );
}

/** The four-across row the reference leads with. Wraps to two, then one. */
export function StatRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid gap-[var(--ais-space-base)] [grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))]',
        className,
      )}
    >
      {children}
    </div>
  );
}
