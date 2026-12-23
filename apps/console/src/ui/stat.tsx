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
  academics: 'bg-[var(--cos-module-academics-bg)] text-[var(--cos-module-academics-ink)]',
  exams: 'bg-[var(--cos-module-exams-bg)] text-[var(--cos-module-exams-ink)]',
  finance: 'bg-[var(--cos-module-finance-bg)] text-[var(--cos-module-finance-ink)]',
  operations: 'bg-[var(--cos-module-operations-bg)] text-[var(--cos-module-operations-ink)]',
  danger: 'bg-[var(--cos-pill-high-risk-bg)] text-[var(--cos-pill-high-risk-ink)]',
  success: 'bg-[var(--cos-pill-paid-bg)] text-[var(--cos-pill-paid-ink)]',
};

/**
 * One of the figures a tile's value is part of: teachers today are available
 * or on leave. The highlighted one is the number the tile is about.
 */
export type StatPart = { key: string; label: string; value: string; highlight: boolean };

export function StatTile({
  label,
  value,
  note,
  delta,
  deltaTone,
  parts,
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
  /**
   * The figures beside the value, as pills under the label. The highlighted
   * part is filled and ringed in the success colour, and the value wears that
   * colour too, so a principal's eye lands on "available" before "on leave".
   */
  parts?: readonly StatPart[] | null | undefined;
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
              muted && 'text-[var(--cos-color-text-disabled)]',
              !muted && parts?.some((p) => p.highlight) && 'text-[var(--cos-pill-paid-ink)]',
            )}
          >
            {value}
          </span>
          <span className="mt-1.5 block text-row-title font-bold tracking-row-title">{label}</span>
          {note ? (
            <span className="mt-0.5 block text-meta text-muted-foreground">{note}</span>
          ) : null}
          {parts?.length ? (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {parts.map((part) => (
                <span
                  key={part.key}
                  data-part={part.key}
                  data-highlight={part.highlight ? 'true' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-meta',
                    part.highlight
                      ? 'bg-[var(--cos-pill-paid-bg)] font-bold text-[var(--cos-pill-paid-ink)] shadow-[inset_0_0_0_1px_currentColor]'
                      : 'bg-muted font-semibold text-muted-foreground',
                  )}
                >
                  {part.highlight ? (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                  ) : null}
                  <span className="tabular-nums">{part.value}</span> {part.label}
                </span>
              ))}
            </span>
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
                ? 'bg-[var(--cos-pill-high-risk-bg)] text-[var(--cos-pill-high-risk-ink)]'
                : deltaTone === 'neutral'
                  ? 'bg-muted text-muted-foreground'
                  : 'bg-[var(--cos-pill-paid-bg)] text-[var(--cos-pill-paid-ink)]',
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
