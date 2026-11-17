import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { CalendarDays } from 'lucide-react';
import { cn } from '../lib/cn.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Tint } from './tint.js';
import { tintEdge, tintInk, tintSolid, tintWash } from './tint.js';
import { Card, CardTitle } from './card.js';
import { Badge } from './badge.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The reference look's two side lists (S4-WEB-20): coloured notices, and
 * upcoming events behind a date chip.
 *
 * Presentational only. Where the notices and events come from is the
 * dashboard item's business; these take rows and draw them, and say so in the
 * school's words when there are none rather than drawing an empty box.
 */

const ENTER = { duration: 0.2, ease: [0.22, 1, 0.36, 1] } as const;

/** The language the console is in, for dates. Falls back to the browser's. */
function useLocale(): string | undefined {
  const language = useLanguage();
  return language ? (intlTag(language.locale)) : undefined;
}

export interface Notice {
  readonly id: string;
  readonly title: string;
  readonly body?: string | undefined;
  /** When it was posted. An ISO date or a Date. */
  readonly date: string | Date;
  readonly tint: Tint;
  /** Unread by this person. */
  readonly isNew?: boolean | undefined;
}

export function NoticeList({ items, className }: { items: readonly Notice[]; className?: string }) {
  const t = useStrings();
  const locale = useLocale();
  if (items.length === 0) {
    return <p className="m-0 py-4 text-center text-meta text-muted-foreground" data-part="notices-empty">{t.look.noNotices}</p>;
  }
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-2 p-0', className)} data-part="notices">
      {items.map((n, i) => (
        <motion.li
          key={n.id}
          initial={{ y: 4 }}
          animate={{ y: 0 }}
          transition={{ ...ENTER, delay: i * 0.03 }}
          className={cn(
            'relative flex flex-col gap-1 overflow-hidden rounded-inner border py-2.5 pl-4 pr-3',
            tintWash({ tint: n.tint }),
            tintEdge({ tint: n.tint }),
          )}
          data-tint={n.tint}
        >
          {/* The coloured edge: which kind of notice, before it is read. */}
          <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', tintSolid({ tint: n.tint }))} />
          <span className="flex items-start justify-between gap-2">
            <span className={cn('text-row-title font-semibold', tintInk({ tint: n.tint }))}>{n.title}</span>
            {n.isNew ? (
              <Badge className={cn('shrink-0 px-2 py-px', tintSolid({ tint: n.tint }))}>{t.look.isNew}</Badge>
            ) : null}
          </span>
          {n.body ? <span className="text-meta text-foreground">{n.body}</span> : null}
          <span className="flex items-center gap-1 text-meta text-muted-foreground">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            <time dateTime={new Date(n.date).toISOString()}>
              {new Date(n.date).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
            </time>
          </span>
        </motion.li>
      ))}
    </ul>
  );
}

export interface UpcomingEvent {
  readonly id: string;
  readonly title: string;
  /** Who or where: "Class 9", "Main hall". */
  readonly meta?: string | undefined;
  readonly date: string | Date;
  /** Already formatted, where the event has a time: "10:00 AM". */
  readonly time?: string | undefined;
  readonly tint?: Tint | undefined;
}

/**
 * The date chip: the day large, the month small, in the event's tint.
 *
 * Exported because a timetable or a calendar row wants the same chip, and two
 * different date chips in one console is the drift this layer exists to stop.
 */
export function DateChip({ date, tint = 'blue' }: { date: string | Date; tint?: Tint }) {
  const locale = useLocale();
  const d = new Date(date);
  return (
    <span
      className={cn('flex w-12 shrink-0 flex-col items-center justify-center rounded-inner py-1.5 leading-none', tintWash({ tint }))}
      aria-hidden="true"
    >
      <span className="text-card-title font-semibold tabular-nums">{d.toLocaleDateString(locale, { day: '2-digit' })}</span>
      <span className="mt-0.5 text-[length:var(--cos-type-section-label-size)] font-bold uppercase tracking-label">
        {d.toLocaleDateString(locale, { month: 'short' })}
      </span>
    </span>
  );
}

export function EventList({ items, className }: { items: readonly UpcomingEvent[]; className?: string }) {
  const t = useStrings();
  const locale = useLocale();
  if (items.length === 0) {
    return <p className="m-0 py-4 text-center text-meta text-muted-foreground" data-part="events-empty">{t.look.noEvents}</p>;
  }
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-2 p-0', className)} data-part="events">
      {items.map((e, i) => (
        <motion.li
          key={e.id}
          initial={{ y: 4 }}
          animate={{ y: 0 }}
          transition={{ ...ENTER, delay: i * 0.03 }}
          className="flex items-center gap-3 rounded-inner border border-border bg-card p-2"
        >
          <DateChip date={e.date} tint={e.tint ?? 'blue'} />
          <span className="flex min-w-0 flex-1 flex-col">
            {/* The chip is hidden from a screen reader, so the date is said here. */}
            <span className="sr-only">
              {new Date(e.date).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}
            </span>
            <span className="truncate text-row-title font-semibold">{e.title}</span>
            {e.meta ? <span className="truncate text-meta text-muted-foreground">{e.meta}</span> : null}
          </span>
          {e.time ? (
            <span className="shrink-0 rounded-chip border border-border px-2 py-1 text-meta font-semibold text-primary tabular-nums">
              {e.time}
            </span>
          ) : null}
        </motion.li>
      ))}
    </ul>
  );
}

/** A card holding one of the lists: title with an icon, the list, and a "view all" link at the foot. */
export function ListCard({
  title,
  icon,
  footer,
  children,
  className,
}: {
  title: string;
  icon?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <Card className={cn('flex min-w-0 flex-col gap-[var(--cos-space-base)]', className)}>
      <CardTitle className="flex items-center gap-2">
        {icon ? <span className="flex text-primary [&_svg]:size-[18px]" aria-hidden="true">{icon}</span> : null}
        {title}
      </CardTitle>
      {children}
      {footer ? <div className="text-meta font-semibold text-primary">{footer}</div> : null}
    </Card>
  );
}
