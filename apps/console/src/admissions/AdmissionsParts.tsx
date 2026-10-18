import type { ReactNode } from 'react';
import {
  BadgeCheck,
  Ban,
  CircleCheck,
  CircleX,
  Clock,
  FileText,
  GraduationCap,
  Layers,
  MessageSquare,
  ThumbsUp,
} from 'lucide-react';
import { cn } from '../lib/cn.js';

/**
 * The admissions funnel, as tiles.
 *
 * A row of chips said the same thing and said it small. These are the first
 * thing on the screen because a funnel is a set of counts before it is a list -
 * the question "how many are waiting on us" comes before "which ones".
 *
 * The stages themselves still come from the server. Nothing here lists them,
 * orders them or names them: a school that adds a stage gets a tile for it,
 * and the icon and tint fall back rather than the tile going missing.
 */

/** The look of each stage. Keyed, because the order is the server's. */
const STAGE_STYLE: Record<
  string,
  { icon: ReactNode; bg: string; fg: string; wash: string }
> = {
  all: {
    icon: <Layers className="size-5" />,
    bg: 'bg-[var(--ais-module-academics-bg)]',
    fg: 'text-[var(--ais-module-academics-ink)]',
    wash: 'bg-[var(--ais-module-academics-bg)]',
  },
  enquiry: {
    icon: <MessageSquare className="size-5" />,
    bg: 'bg-[var(--ais-module-operations-bg)]',
    fg: 'text-[var(--ais-module-operations-ink)]',
    wash: 'bg-[var(--ais-module-operations-bg)]',
  },
  applied: {
    icon: <FileText className="size-5" />,
    bg: 'bg-[var(--ais-pill-pending-bg)]',
    fg: 'text-[var(--ais-pill-pending-ink)]',
    wash: 'bg-[var(--ais-pill-pending-bg)]',
  },
  assessment: {
    icon: <BadgeCheck className="size-5" />,
    bg: 'bg-[var(--ais-pill-high-risk-bg)]',
    fg: 'text-[var(--ais-pill-high-risk-ink)]',
    wash: 'bg-[var(--ais-pill-high-risk-bg)]',
  },
  waitlisted: {
    icon: <Clock className="size-5" />,
    bg: 'bg-[var(--ais-module-exams-bg)]',
    fg: 'text-[var(--ais-module-exams-ink)]',
    wash: 'bg-[var(--ais-module-exams-bg)]',
  },
  offered: {
    icon: <ThumbsUp className="size-5" />,
    bg: 'bg-[var(--ais-pill-selected-bg)]',
    fg: 'text-[var(--ais-pill-selected-ink)]',
    wash: 'bg-[var(--ais-pill-selected-bg)]',
  },
  accepted: {
    icon: <CircleCheck className="size-5" />,
    bg: 'bg-[var(--ais-pill-paid-bg)]',
    fg: 'text-[var(--ais-pill-paid-ink)]',
    wash: 'bg-[var(--ais-pill-paid-bg)]',
  },
  enrolled: {
    icon: <GraduationCap className="size-5" />,
    bg: 'bg-[var(--ais-module-academics-bg)]',
    fg: 'text-[var(--ais-module-academics-ink)]',
    wash: 'bg-[var(--ais-module-academics-bg)]',
  },
  rejected: {
    icon: <CircleX className="size-5" />,
    bg: 'bg-[var(--ais-pill-high-risk-bg)]',
    fg: 'text-[var(--ais-pill-high-risk-ink)]',
    wash: 'bg-[var(--ais-pill-high-risk-bg)]',
  },
  withdrawn: {
    icon: <Ban className="size-5" />,
    bg: 'bg-[var(--ais-pill-skipped-bg)]',
    fg: 'text-[var(--ais-pill-skipped-ink)]',
    wash: 'bg-[var(--ais-pill-skipped-bg)]',
  },
};

/**
 * What an unknown stage looks like.
 *
 * Spelled out rather than read back out of the table above with an assertion:
 * a school may add a stage this file has never heard of, and the tile must
 * still draw. An assertion here would be a claim that 'all' is present, which
 * is true today and is not the kind of thing worth depending on.
 */
const FALLBACK = {
  icon: <Layers className="size-5" />,
  bg: 'bg-[var(--ais-pill-skipped-bg)]',
  fg: 'text-[var(--ais-pill-skipped-ink)]',
  wash: 'bg-[var(--ais-pill-skipped-bg)]',
};

export function StageTile({
  stage,
  label,
  note,
  count,
  selected = false,
  onSelect,
}: {
  /** The server's own key. Unknown ones get the default look, not no tile. */
  stage: string;
  label: string;
  note: string;
  count: number;
  selected?: boolean;
  onSelect: () => void;
}) {
  const style = STAGE_STYLE[stage] ?? FALLBACK;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'group relative flex items-start gap-3 overflow-hidden rounded-card border bg-card p-4 text-left',
        'shadow-card transition-all hover:shadow-raised',
        // The chosen one is outlined rather than filled: a filled tile in a
        // grid of ten reads as a different kind of thing, not as the one
        // that is selected.
        selected ? 'border-[var(--ais-color-accent-indigo)] ring-1 ring-[var(--ais-color-accent-indigo)]' : 'border-border',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      <span
        className={cn(
          'relative flex size-10 shrink-0 items-center justify-center rounded-inner',
          style.bg,
          style.fg,
        )}
      >
        {style.icon}
      </span>

      <span className="relative min-w-0 flex-1">
        {/* The number first and largest: this tile is a count. */}
        <span className="block text-[22px] font-extrabold leading-none tracking-[-0.5px]">
          {count}
        </span>
        <span className="mt-1.5 block text-[12.5px] font-bold leading-tight">{label}</span>
        <span className="mt-0.5 block text-[11px] text-muted-foreground">{note}</span>
      </span>

      {/* The curved wash, as on the roster cards - one vocabulary. */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -bottom-6 -right-4 h-20 w-32 rounded-tl-[100%] opacity-50',
          style.wash,
        )}
      />
    </button>
  );
}

/**
 * What to do first, for a school with an empty funnel.
 *
 * An empty list plus a button is a screen that says "nothing here"; the order
 * of the work is the part a registrar who has never used this before actually
 * needs. It stays after the first application arrives, because the fourth step
 * is the one people forget.
 */
export function GettingStarted({
  title,
  lead,
  steps,
}: {
  title: string;
  lead: string;
  steps: readonly { title: string; detail: string }[];
}) {
  return (
    <section className="relative flex flex-col gap-5 overflow-hidden rounded-section border border-border bg-card p-5">
      <header className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-pill-selected-bg)] text-[var(--ais-pill-selected-ink)]">
          <Lightbulb />
        </span>
        <span>
          <h2 className="m-0 text-[15px] font-bold leading-tight">{title}</h2>
          <p className="m-0 mt-0.5 text-[11.5px] text-muted-foreground">{lead}</p>
        </span>
      </header>

      <ol className="relative m-0 flex list-none flex-col gap-4 p-0">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            {/* Numbered, because these are in order. A bullet would say they
                are alternatives. */}
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--ais-pill-selected-bg)] text-[12px] font-bold text-[var(--ais-pill-selected-ink)]">
              {index + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-bold leading-tight">{step.title}</span>
              <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                {step.detail}
              </span>
            </span>
          </li>
        ))}
      </ol>

      {/*
        The artwork, under the steps.

        `mix-blend-multiply` is what removes its white field against the card:
        the source is a drawing on white rather than a transparent PNG, and
        multiplying white by the surface leaves the surface. In dark mode that
        would multiply against a near-black card and swallow the drawing, so
        the blend is switched off there and the opacity eased instead - an
        illustration that is slightly bright on dark is better than one that
        has gone black.
      */}
      <picture className="relative mt-1">
        <source srcSet="/images/admissions-1120.webp" media="(min-width: 1280px)" type="image/webp" />
        <source srcSet="/images/admissions-560.webp" type="image/webp" />
        <img
          src="/images/admissions-560.png"
          alt=""
          loading="lazy"
          width={560}
          height={316}
          className="mx-auto block w-full max-w-[320px] mix-blend-multiply dark:opacity-85 dark:mix-blend-normal"
        />
      </picture>

      {/* A wash in the corner, the same family as everywhere else. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-[var(--ais-pill-selected-bg)] opacity-40 blur-2xl"
      />
    </section>
  );
}

function Lightbulb() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
      aria-hidden="true"
    >
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.5.4.8 1 .9 1.6l.1.6h5.2l.1-.6c.1-.6.4-1.2.9-1.6A6 6 0 0 0 12 3Z" />
    </svg>
  );
}
