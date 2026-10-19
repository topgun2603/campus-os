import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/**
 * One number, with an icon and a corner wash.
 *
 * Shared, because it turned out not to be the dashboard's shape: the register
 * counts present, absent and late in the same tile, and admissions counts a
 * funnel stage. Three screens with three nearly-identical tiles is how a
 * console ends up with three slightly different ideas of what a number looks
 * like.
 *
 * The wash is deliberately NOT a sparkline. A line drawn from nothing reads as
 * a trend, and inventing a trend is the one thing these screens' own comments
 * forbid. Where a real series exists, a real chart goes beside it instead.
 */
export type StatTint = 'academics' | 'exams' | 'finance' | 'operations' | 'danger' | 'success';

const TINTS: Record<StatTint, string> = {
  academics: 'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
  exams: 'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
  finance: 'bg-[var(--ais-module-finance-bg)] text-[var(--ais-module-finance-ink)]',
  operations: 'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
  danger: 'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]',
  success: 'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
};

export function StatTile({
  label,
  value,
  note,
  delta,
  deltaTone,
  icon,
  tint,
  muted = false,
  action,
  className,
}: {
  label: string;
  value: string;
  // `| undefined` explicitly on each: exactOptionalPropertyTypes is on, so a
  // caller forwarding a field that may be absent should not have to build the
  // props object conditionally to say "there may not be one".
  note?: string | null | undefined;
  delta?: string | null | undefined;
  /**
   * Whether the delta is good news. The dashboard's API says good, bad or
   * neutral; the gallery and the register say up or down. Bad and down are
   * the one red pill, neutral is grey, and anything else is good news.
   */
  deltaTone?: string | null | undefined;
  /** One link under the note: the next thing to do about this number. */
  action?: ReactNode;
  icon: ReactNode;
  tint: StatTint;
  /** A panel with nothing behind it yet: the number is a dash, not a zero. */
  muted?: boolean;
  className?: string;
}) {
  return (
    <article
      className={cn(
        'relative flex flex-col gap-3 overflow-hidden rounded-card border border-border bg-card p-4 shadow-card',
        className,
      )}
    >
      {/*
        First, not last.

        The wash and the text are both positioned, so with no z-index they
        paint in document order - and drawn after the text it sat on top of
        the label at 45% opacity. Nothing caught it because nothing used this
        component until the screens moved onto it.
      */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -bottom-6 -right-3 h-20 w-32 rounded-tl-[100%] opacity-45',
          TINTS[tint].split(' ')[0],
        )}
      />

      <div className="relative flex items-start gap-3">
        <span
          className={cn(
            'relative flex size-10 shrink-0 items-center justify-center rounded-inner',
            TINTS[tint],
          )}
        >
          {icon}
        </span>
        <span className="relative min-w-0 flex-1">
          <span
            className={cn(
              'block text-metric font-extrabold tracking-metric',
              muted && 'text-[var(--ais-color-text-disabled)]',
            )}
          >
            {value}
          </span>
          <span className="mt-1.5 block text-row-title font-bold tracking-row-title">{label}</span>
          {note ? (
            <span className="mt-0.5 block text-meta text-muted-foreground">{note}</span>
          ) : null}
          {action ? <span className="mt-1.5 block text-meta">{action}</span> : null}
        </span>
        {delta ? (
          <span
            className={cn(
              'relative shrink-0 rounded-pill px-2 py-0.5 text-meta font-semibold',
              /*
               * The API says "bad"; this used to test only for "down", so
               * every falling attendance rate on the dashboard wore the green
               * pill of good news.
               */
              deltaTone === 'down' || deltaTone === 'bad'
                ? 'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]'
                : deltaTone === 'neutral'
                  ? 'bg-muted text-muted-foreground'
                  : 'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
            )}
            data-tone={deltaTone ?? undefined}
          >
            {delta}
          </span>
        ) : null}
      </div>
    </article>
  );
}
