import type { ReactNode } from 'react';
import { Quote } from 'lucide-react';
import { cn } from '../lib/cn.js';

/**
 * The dashboard's own furniture.
 *
 * Kept beside the screen rather than in `ui/`, because none of it is general:
 * a welcome hero and a quick-action tile are this screen's shapes, and putting
 * them in the shared layer would invite a second screen to use them for
 * something they do not mean.
 */

/**
 * The welcome banner.
 *
 * A dashboard that opens on five numbers and nothing else is a report. The
 * school's own name, large, is what makes the console feel like theirs.
 *
 * The illustration is an artwork rather than a photograph, and that is the
 * right choice for a product one build of which serves every school: a picture
 * of somebody else's campus on every screen is a picture that is wrong for all
 * of them. When a school uploads its own, this is what it replaces.
 */
export function WelcomeHero({
  eyebrow,
  title,
  tagline,
}: {
  eyebrow: string;
  title: string;
  tagline: string;
}) {
  return (
    <section className="relative overflow-hidden rounded-section border border-border bg-card">
      {/* The wash behind the words, and the one behind the drawing. Two stops
          of the same indigo so the banner reads as lit from the right. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(105deg,var(--ais-pill-selected-bg)_0%,var(--ais-color-surface-card)_46%,var(--ais-module-operations-bg)_100%)] opacity-70"
      />

      {/*
        The illustration, bleeding off the right edge.

        Absolutely positioned rather than a flex sibling, so the banner's
        height is set by the words and the picture fills whatever that leaves -
        a text block and an image competing for height is how a hero ends up
        different on every screen width.

        The gradient over its left edge is a mask, not decoration: it fades the
        picture into the card so the heading sits on flat colour and stays
        readable at any width, without the image needing a matching background.

        Hidden below `md`. On a phone the words take the whole banner; a
        200px-wide slice of a school building is not a smaller illustration, it
        is a crop of a wall.
      */}
      <picture className="pointer-events-none absolute inset-y-0 right-0 hidden w-[62%] md:block">
        <source
          media="(min-width: 1280px)"
          srcSet="/images/school-2000.webp"
          type="image/webp"
        />
        <source srcSet="/images/school-1200.webp" type="image/webp" />
        <img
          src="/images/school-1200.jpg"
          alt=""
          /* The first thing on the first screen: fetched eagerly and early,
             rather than lazily like everything below the fold. */
          loading="eager"
          fetchPriority="high"
          width={1200}
          height={410}
          className="h-full w-full object-cover object-left"
        />
      </picture>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[62%] bg-[linear-gradient(90deg,var(--ais-color-surface-card)_0%,transparent_38%)] md:block"
      />

      <div className="relative flex items-center gap-6 p-6 sm:p-8">
        <div className="min-w-0 max-w-[46ch]">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ais-color-text-faint)]">
            {eyebrow}
          </p>
          <h1 className="m-0 mt-2 text-[28px] font-extrabold leading-[1.15] tracking-[-0.8px] sm:text-[32px]">
            {title}
          </h1>
          <p className="m-0 mt-2 text-[13px] text-[var(--ais-color-text-secondary)]">{tagline}</p>
          {/* A short rule under the tagline, in the action colour. It gives the
              block a foot so the text does not float in the gradient. */}
          <span
            aria-hidden="true"
            className="mt-4 block h-1 w-16 rounded-pill bg-[var(--ais-color-accent-indigo)] opacity-70"
          />
        </div>
      </div>
    </section>
  );
}

/** Today's date, and a line to read while the tea arrives. */
export function TodayCard({
  weekday,
  date,
  quote,
  icon,
}: {
  weekday: string;
  date: string;
  quote: string;
  icon: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-section border border-border bg-card p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-inner bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]">
          {icon}
        </span>
        <span className="flex flex-col">
          <span className="text-[11px] text-muted-foreground">{weekday}</span>
          <span className="text-[17px] font-extrabold leading-tight tracking-[-0.4px]">{date}</span>
        </span>
      </div>

      <p className="m-0 flex gap-2 rounded-inner bg-[var(--ais-pill-paid-bg)] p-3 text-[12px] italic text-[var(--ais-pill-paid-ink)]">
        <Quote className="size-3.5 shrink-0 rotate-180" />
        {quote}
      </p>
    </section>
  );
}

/**
 * The dashboard's KPI tile is the shared stat tile.
 *
 * Kept as a named re-export rather than a rename at every call site: three
 * screens now draw the same tile and the shared one is where it lives.
 */
export { StatTile as KpiTile } from '../ui/stat.js';

/** A panel: a titled area with an optional action in its top-right. */
export function Panel({
  title,
  icon,
  action,
  children,
  className,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'flex flex-col gap-4 rounded-section border border-border bg-card p-5',
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3">
        <h2 className="m-0 flex items-center gap-2 text-[15px] font-bold leading-tight">
          {icon ? <span className="text-[var(--ais-color-accent-indigo)]">{icon}</span> : null}
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

/**
 * The empty state inside a panel.
 *
 * The design system's rule: "say what belongs here in the school's words, give
 * one primary action, and an import path where it exists". So a sentence about
 * what will appear, not "no data", and a button where there is something the
 * reader can actually do next.
 */
export function PanelEmpty({
  icon,
  title,
  lead,
  action,
}: {
  icon: ReactNode;
  title: string;
  lead: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-inner border border-dashed border-border bg-muted/60 px-6 py-10 text-center">
      <span className="flex size-11 items-center justify-center rounded-inner bg-card text-[var(--ais-color-accent-indigo)] shadow-card">
        {icon}
      </span>
      <p className="m-0 mt-1 text-[13px] font-bold">{title}</p>
      <p className="m-0 max-w-[46ch] text-[11.5px] text-muted-foreground">{lead}</p>
      {action ? <span className="mt-2">{action}</span> : null}
    </div>
  );
}

/** One of the four things somebody opens this console to do. */
export function QuickAction({
  title,
  why,
  icon,
  tint,
  onClick,
}: {
  title: string;
  why: string;
  icon: ReactNode;
  tint: 'academics' | 'exams' | 'finance' | 'operations';
  onClick: () => void;
}) {
  const tints: Record<string, string> = {
    academics: 'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
    exams: 'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
    finance: 'bg-[var(--ais-module-finance-bg)] text-[var(--ais-module-finance-ink)]',
    operations: 'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex items-center gap-3 rounded-inner border border-border bg-card p-3 text-left',
        'transition-colors hover:bg-muted',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      <span
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-chip', tints[tint])}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-bold leading-tight">{title}</span>
        <span className="block text-[11px] text-muted-foreground">{why}</span>
      </span>
      <span
        aria-hidden="true"
        className="text-muted-foreground transition-transform group-hover:translate-x-0.5"
      >
        ›
      </span>
    </button>
  );
}
