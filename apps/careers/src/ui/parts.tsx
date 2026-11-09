/**
 * The site's building blocks, on shadcn/ui primitives and Tailwind (ADR-0023).
 * Server components: plain markup, so a page is complete HTML before any
 * JavaScript arrives. Motion comes from the client wrappers in ./motion.
 */
import { ArrowRight, Briefcase, Clock, GraduationCap, Lock, MapPin, SearchX, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { JobSummary, SchoolRef } from '../careers-api.ts';
import { experienceText, fitJobOf, postedAgo, salaryText } from '../careers-api.ts';
import { BOARD_LABEL, CAMPUS_LABEL, MEDIUM_LABEL, PERK_LABEL, PUPILS_LABEL, TYPE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { FitMark } from '../candidate/fit.tsx';
import { Button } from './button.tsx';
import { LiftLink } from './motion.tsx';
import { PERK_ICON } from './perk-icons.ts';
import { Skeleton } from './skeleton.tsx';

/** The mark: a doorway opening onto an ember sunrise - the next classroom. */
export function Logo({ name, onDark = false }: { name: string; onDark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true" className="flex-none">
        <defs>
          <linearGradient id="lg-door" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--primary)" />
            <stop offset="1" stopColor="var(--deep)" />
          </linearGradient>
        </defs>
        <rect width="34" height="34" rx="11" fill="url(#lg-door)" />
        <path d="M10 27V14a7 7 0 0 1 14 0v13" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="17" cy="20" r="4.2" fill="var(--cta)" />
        <path d="M8 27h18" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      <span className={cn('display whitespace-nowrap text-[19px] font-semibold leading-none sm:text-[21px]', onDark ? 'text-white' : 'text-foreground')}>{name}</span>
    </span>
  );
}

export function PageWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('page-wrap', className)}>{children}</div>;
}

// ------------------------------------------------------------------ crest

const CREST_SIZE = {
  sm: 'size-11 rounded-[14px] text-[15px]',
  md: 'size-14 rounded-[18px] text-lg',
  lg: 'size-20 rounded-[24px] text-2xl sm:size-24 sm:text-3xl',
  xl: 'size-24 rounded-[28px] text-3xl sm:size-32 sm:text-4xl',
} as const;

/**
 * A school's face without a logo: its initials on one of six crest palettes,
 * with a shield line and a soft shine. Decorative; the name is in the text.
 */
export function Crest({ school, size = 'md', className }: { school: Pick<SchoolRef, 'crest' | 'name'>; size?: keyof typeof CREST_SIZE; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative isolate inline-grid flex-none place-items-center overflow-hidden font-bold tracking-wide text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]',
        `crest-${school.crest.palette % 6}`,
        CREST_SIZE[size],
        className,
      )}
    >
      <svg className="absolute inset-0 -z-10 size-full" viewBox="0 0 40 40" preserveAspectRatio="none">
        <path d="M0 0 H40 V18 Q20 30 0 18 Z" fill="rgba(255,255,255,0.10)" />
        <circle cx="34" cy="36" r="10" fill="rgba(255,255,255,0.08)" />
      </svg>
      <span className="display">{school.crest.initials}</span>
    </span>
  );
}

// --------------------------------------------------------------- job card

export function Meta({ icon: Icon, children, className }: { icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground', className)}>
      {Icon ? <Icon className="size-3.5 flex-none" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function BoardPill({ board, className }: { board: SchoolRef['board']; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-accent-foreground', className)}>
      {BOARD_LABEL[board]}
    </span>
  );
}

/** What is not the default for this school: "Residential", "Girls' school", "Hindi medium". Empty for a day, co-ed, English school. */
export function schoolNote(job: Pick<JobSummary, 'mediums' | 'campus' | 'pupils'>): string[] {
  const out: string[] = [];
  if (job.campus !== 'day') out.push(CAMPUS_LABEL[job.campus as keyof typeof CAMPUS_LABEL] ?? job.campus);
  if (job.pupils !== 'co_ed') out.push(PUPILS_LABEL[job.pupils as keyof typeof PUPILS_LABEL] ?? job.pupils);
  for (const m of job.mediums) if (m !== 'english') out.push(MEDIUM_LABEL[m as keyof typeof MEDIUM_LABEL] ?? m);
  return out;
}

/** One quiet line under the facts: the non-default school traits, and up to two perk icons. Nothing when there is nothing to say. */
function SchoolLine({ job }: { job: JobSummary }) {
  const note = schoolNote(job);
  const perks = job.perkKeys.filter((k) => k in PERK_ICON).slice(0, 2);
  if (note.length === 0 && perks.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
      {note.length > 0 ? <span className="font-medium">{note.join(' · ')}</span> : null}
      {perks.map((k) => {
        const Icon = PERK_ICON[k as keyof typeof PERK_ICON];
        return (
          <span key={k} className="inline-flex items-center gap-1" title={PERK_LABEL[k as keyof typeof PERK_LABEL]}>
            <Icon className="size-3.5 flex-none text-primary" aria-hidden="true" />
            <span className="sr-only">{PERK_LABEL[k as keyof typeof PERK_LABEL]}</span>
          </span>
        );
      })}
    </p>
  );
}

const isFresh = (iso: string, now: number) => now - Date.parse(iso) < 24 * 3_600_000;

/**
 * A job on the board: crest, title, school and city, the salary band large
 * enough to compare at a glance, and the four facts a teacher scans for.
 * A signed-in candidate also gets a quiet fit mark in the footer row; the
 * card itself stays server-rendered and the same for everyone else.
 */
export function JobCard({ job, now, className }: { job: JobSummary; now: number; className?: string }) {
  const fresh = isFresh(job.postedAt, now);
  return (
    <LiftLink
      href={`/jobs/${job.slug}`}
      className={cn(
        'group relative flex h-full flex-col gap-4 rounded-card border bg-card p-5 shadow-soft outline-none transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:p-6',
        className,
      )}
    >
      <div className="flex items-start gap-4">
        <Crest school={job.school} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-bold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary">{job.title}</h3>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">
            <span className="font-semibold text-foreground/80">{job.school.name}</span>
          </p>
        </div>
        <span className="flex flex-none flex-col items-end gap-1.5">
          <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums', fresh ? 'text-primary' : 'text-muted-foreground')}>
            {fresh ? <span className="size-1.5 rounded-full bg-cta" aria-hidden="true" /> : null}
            {postedAgo(job.postedAt, now)}
          </span>
          {job.urgent ? (
            <span className="rounded-full bg-highlight px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-highlight-foreground">Hiring fast</span>
          ) : null}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Meta icon={MapPin}>{job.school.city}</Meta>
        <Meta icon={GraduationCap}>{experienceText(job.experience)}</Meta>
        <Meta icon={Clock}>{TYPE_LABEL[job.type]}</Meta>
        <BoardPill board={job.school.board} />
      </div>
      <SchoolLine job={job} />
      <div className="mt-auto flex items-end justify-between gap-3 border-t border-dashed pt-4">
        <p className="shrink-0">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Monthly salary</span>
          <span className="display text-[22px] font-semibold tabular-nums text-foreground">{salaryText(job.salary)}</span>
        </p>
        <FitMark job={fitJobOf(job)} />
        <span className="inline-flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground transition-colors group-hover:bg-cta group-hover:text-cta-foreground">
          <ArrowRight className="size-[18px]" aria-hidden="true" />
          <span className="sr-only">View job</span>
        </span>
      </div>
    </LiftLink>
  );
}

export function JobCardSkeleton() {
  return (
    <div className="flex h-full flex-col gap-4 rounded-card border bg-card p-5 shadow-soft sm:p-6" aria-hidden="true">
      <div className="flex items-start gap-4">
        <Skeleton className="size-11 rounded-[14px]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <Skeleton className="h-4 w-12" />
      </div>
      <div className="flex gap-4">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-16" />
      </div>
      <div className="mt-auto flex items-end justify-between border-t border-dashed pt-4">
        <div className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-32" />
        </div>
        <Skeleton className="size-10 rounded-full" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- headings

export function Eyebrow({ children, className, onDark = false }: { children: ReactNode; className?: string; onDark?: boolean }) {
  return (
    <p className={cn('inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em]', onDark ? 'text-white/70' : 'text-primary', className)}>
      <span className={cn('h-px w-6', onDark ? 'bg-cta' : 'bg-cta')} aria-hidden="true" />
      {children}
    </p>
  );
}

export function SectionHeading({ eyebrow, title, body, action, id }: { eyebrow?: string; title: ReactNode; body?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 sm:mb-10">
      <div className="max-w-2xl">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h2 id={id} className="display mt-3 text-[32px] font-semibold leading-[1.05] text-foreground sm:text-[44px]">
          {title}
        </h2>
        {body ? <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground sm:text-base">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

// ------------------------------------------------------------------ states

export type StateKind = 'empty' | 'noResults' | 'notFound' | 'error' | 'offline' | 'noPermission' | 'busy';

const STATE: Record<StateKind, { icon: LucideIcon; title: string; body: string; tone: 'calm' | 'warn' }> = {
  empty: { icon: Briefcase, title: 'No openings just yet', body: 'Schools on the network post here first. New roles usually arrive every morning – check back soon.', tone: 'calm' },
  noResults: { icon: SearchX, title: 'Nothing matches those filters', body: 'Try a nearby city, a wider salary band or another board. Every filter you remove widens the search.', tone: 'calm' },
  notFound: { icon: SearchX, title: 'That page has moved on', body: 'The job may have been filled or closed by the school. There are plenty more on the board.', tone: 'calm' },
  error: { icon: TriangleAlert, title: 'We could not load this', body: 'Something went wrong on our side. It is not you – try again in a moment.', tone: 'warn' },
  busy: { icon: TriangleAlert, title: 'A lot of people are looking right now', body: 'Give it a few seconds and try again.', tone: 'warn' },
  offline: { icon: WifiOff, title: 'You are offline', body: 'Check your connection. Anything you typed is still here, and we will pick up where you left off.', tone: 'warn' },
  noPermission: { icon: Lock, title: 'Sign in to see this', body: 'Your profile and applications are private to you. Sign in with Google, your email and password, or your phone.', tone: 'calm' },
};

/** One of the five states (and their cousins), drawn the same way on every screen. */
export function StateView({ kind, action, title, body, compact = false }: { kind: StateKind; action?: { href: string; label: string } | ReactNode; title?: string; body?: string; compact?: boolean }) {
  const s = STATE[kind];
  const Icon = s.icon;
  return (
    <section
      role={kind === 'error' || kind === 'offline' ? 'alert' : 'status'}
      data-state={kind}
      className={cn('mx-auto flex max-w-lg flex-col items-center text-center', compact ? 'py-10' : 'py-16 sm:py-24')}
    >
      <span
        className={cn(
          'relative grid size-20 place-items-center rounded-[26px]',
          s.tone === 'warn' ? 'bg-highlight text-highlight-foreground' : 'bg-accent text-accent-foreground',
        )}
      >
        <Icon className="size-9" aria-hidden="true" strokeWidth={1.8} />
        <span className="absolute -right-1.5 -top-1.5 size-4 rounded-full border-4 border-background bg-cta" aria-hidden="true" />
      </span>
      <h2 className="display mt-6 text-[28px] font-semibold leading-tight text-foreground sm:text-[34px]">{title ?? s.title}</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{body ?? s.body}</p>
      {action ? (
        <div className="mt-7">
          {typeof action === 'object' && action !== null && 'href' in action && 'label' in action ? (
            <Button asChild variant={kind === 'noPermission' ? 'cta' : 'outline'} size="lg">
              <a href={(action as { href: string }).href}>
                {(action as { label: string }).label} <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          ) : (
            (action as ReactNode)
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Which state a failed read draws. */
export const stateForReason = (reason: 'unreachable' | 'busy' | 'server' | 'invalid'): StateKind => (reason === 'busy' ? 'busy' : 'error');

// ----------------------------------------------------------------- the band

/**
 * The dark band every page opens with, under the header. `tall` for the home
 * hero; the others are a strip with the page's title.
 */
export function Band({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <section className={cn('band relative isolate overflow-hidden', className)}>
      <div className="grid-lines absolute inset-0 -z-10" aria-hidden="true" />
      {children}
    </section>
  );
}
