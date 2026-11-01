/**
 * The site's building blocks, on shadcn/ui primitives and Tailwind (ADR-0023).
 * Server components: plain markup, so a page is complete HTML before any
 * JavaScript arrives. Motion comes from the client wrappers in ./motion.
 */
import { ArrowRight, BookOpen, Library, Lock, Play, SearchX, Star, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { languageName } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import type { MarketCategory, MarketCourse } from '../market.ts';
import { coverIndex, monogram, rupees } from '../market.ts';
import { jsonLdText } from '../seo.ts';
import { Badge } from './badge.tsx';
import { Button } from './button.tsx';
import { LiftLink, PressLink, Reveal, StaggerGrid, StaggerItem } from './motion.tsx';
import { Skeleton } from './skeleton.tsx';

/**
 * The site's mark beside its name: Learn's graduation-play icon (the app's
 * own, S4-WEB-37), or a white-label customer's logo. A white-label host with
 * no logo of its own keeps the drawn leaf in its colours, never Learn's.
 */
export function Logo({
  name,
  onDark = false,
  logoUrl = null,
  learn = false,
}: {
  name: string;
  onDark?: boolean;
  logoUrl?: string | null;
  /** The Learn marketplace itself, not a white-label host. */
  learn?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {logoUrl ? (
        // A white-label customer's own mark (S4-PUB-24): an https address the
        // operator entered. Decorative beside the name, which is the text.
        <img src={logoUrl} alt="" width={32} height={32} className="size-8 flex-none rounded-[10px] object-contain" />
      ) : learn ? (
        <img src="/brand/learn-mark.png" alt="" width={36} height={36} className="size-9 flex-none" />
      ) : (
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" className="flex-none">
          <rect width="32" height="32" rx="10" fill="var(--primary)" />
          <path d="M9 22c0-8 6-13 14-13 0 8-5 14-13 14" fill="var(--cta)" />
          <path d="M10 23c3-5 6-8 10-10" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
      )}
      <span className={cn('text-xl font-extrabold tracking-tight', onDark ? 'text-white' : 'text-foreground')}>{name}</span>
    </span>
  );
}

/** The widest a page's content runs, with the gutters. */
export function PageWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('page-wrap', className)}>{children}</div>;
}

// ------------------------------------------------------------------ cover

/**
 * A course's face without a photograph: one of the six brand cover palettes,
 * the subject as a monogram, and a soft pattern. Decorative; the title is in
 * the card's text for screen readers.
 */
export function Cover({ course, size = 'card', className }: { course: Pick<MarketCourse, 'slug' | 'title' | 'subjectLabel'>; size?: 'card' | 'hero'; className?: string }) {
  const i = coverIndex(course.slug);
  return (
    <div
      className={cn(
        'relative isolate overflow-hidden text-white',
        `cover-${i}`,
        size === 'card' ? 'aspect-[16/10] rounded-[20px]' : 'aspect-video rounded-cover',
        className,
      )}
      aria-hidden="true"
    >
      <svg className="absolute inset-0 -z-10 size-full" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
        <circle cx="172" cy="16" r="48" fill="rgba(255,255,255,0.10)" />
        <circle cx="18" cy="122" r="56" fill="rgba(255,255,255,0.08)" />
        <path d="M0 88 Q50 62 100 84 T200 76" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
        <path d="M0 100 Q50 74 100 96 T200 88" stroke="rgba(255,255,255,0.10)" strokeWidth="2" fill="none" />
      </svg>
      {course.subjectLabel ? (
        <span className="absolute left-3 top-3 max-w-[70%] truncate rounded-button bg-white/18 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider backdrop-blur-sm">
          {course.subjectLabel}
        </span>
      ) : null}
      <span className={cn('absolute bottom-3 left-4 font-extrabold tracking-tight text-white/95', size === 'card' ? 'text-4xl' : 'text-6xl')}>
        {monogram(course.subjectLabel ?? course.title)}
      </span>
      <span
        className={cn(
          'absolute bottom-3 right-3 flex items-center justify-center rounded-full bg-white/22 backdrop-blur-sm transition-colors group-hover:bg-cta group-hover:text-cta-foreground',
          size === 'card' ? 'size-10' : 'size-14',
        )}
      >
        <Play className={cn('fill-current', size === 'card' ? 'ml-0.5 size-4' : 'ml-1 size-6')} />
      </span>
    </div>
  );
}

export function Price({ course, t, size = 'card' }: { course: MarketCourse; t: Strings; size?: 'card' | 'hero' }) {
  if (course.totalPaise === 0) {
    return (
      <Badge variant="secondary" className={size === 'card' ? 'px-3 py-1 text-sm' : 'px-4 py-1.5 text-base'}>
        {t.free}
      </Badge>
    );
  }
  return (
    <span className="flex items-baseline gap-1.5">
      <span className={cn('font-extrabold tracking-tight tabular-nums', size === 'card' ? 'text-lg' : 'text-4xl')}>{rupees(course.totalPaise)}</span>
      <span className="text-xs font-medium text-muted-foreground">{t.inclGst}</span>
    </span>
  );
}

const dot = <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/50" />;

export function CourseCard({ course, t }: { course: MarketCourse; t: Strings }) {
  return (
    <LiftLink
      href={`/courses/${course.slug}`}
      className="course-card group flex h-full flex-col rounded-card border bg-card p-2 shadow-soft outline-none transition-[box-shadow,border-color] hover:border-primary/25 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2"
    >
      <Cover course={course} />
      <div className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2.5 pt-3.5">
        <h3 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight transition-colors group-hover:text-primary">{course.title}</h3>
        <p className="truncate text-sm text-muted-foreground">
          {t.by} <span className="font-semibold text-foreground/85">{course.seller.name}</span>
        </p>
        {course.ratingCount && course.ratingAverage ? (
          <p className="flex items-center gap-1 text-sm" data-part="rating">
            <span className="font-extrabold tabular-nums">{course.ratingAverage.toFixed(1)}</span>
            <Star className="size-4 text-cta" fill="currentColor" strokeWidth={0} aria-hidden="true" />
            <span className="text-xs text-muted-foreground tabular-nums">({course.ratingCount.toLocaleString('en-IN')})</span>
          </p>
        ) : null}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
          <span>{t.lessons(course.lessonCount)}</span>
          {course.classLabel ? (
            <>
              {dot}
              <span>{course.classLabel}</span>
            </>
          ) : null}
          {dot}
          <span>{languageName(course.language)}</span>
        </p>
        <div className="mt-auto pt-3">
          <Price course={course} t={t} />
        </div>
      </div>
    </LiftLink>
  );
}

/** The one course grid, so a skeleton and the real thing share columns. */
export const gridClass = {
  wide: 'grid grid-cols-1 gap-5 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  withSidebar: 'grid grid-cols-1 gap-5 min-[520px]:grid-cols-2 xl:grid-cols-3',
  /** A swipeable row on a phone, the wide grid from 520px up. */
  shelf:
    '-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:w-[80%] [&>*]:flex-none [&>*]:snap-start min-[520px]:mx-0 min-[520px]:grid min-[520px]:grid-cols-2 min-[520px]:gap-5 min-[520px]:overflow-visible min-[520px]:px-0 min-[520px]:pb-0 min-[520px]:[&>*]:w-auto lg:grid-cols-3 xl:grid-cols-4',
} as const;

export function CourseGrid({ courses, t, layout = 'wide' }: { courses: MarketCourse[]; t: Strings; layout?: keyof typeof gridClass }) {
  return (
    <StaggerGrid className={cn('course-grid', gridClass[layout])}>
      {courses.map((c) => (
        <StaggerItem key={c.id} className="min-w-0">
          <CourseCard course={c} t={t} />
        </StaggerItem>
      ))}
    </StaggerGrid>
  );
}

export function CategoryChips({ categories, current, hrefFor, allLabel, allHref, tone = 'plain' }: {
  categories: MarketCategory[];
  current?: string | null;
  hrefFor: (slug: string) => string;
  allLabel?: string;
  allHref?: string;
  tone?: 'plain' | 'hero';
}) {
  const chip =
    tone === 'hero'
      ? 'inline-flex h-9 items-center gap-2 rounded-button border border-white/25 bg-white/10 px-4 text-sm font-semibold text-on-hero backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-cta'
      : 'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-button border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground';
  const count =
    tone === 'hero'
      ? 'rounded-full bg-white/15 px-1.5 text-xs tabular-nums'
      : 'rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground group-aria-[current=page]:bg-white/20 group-aria-[current=page]:text-primary-foreground';
  return (
    <ul className={cn('flex gap-2', tone === 'hero' ? 'flex-wrap' : '-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden')}>
      {allLabel && allHref ? (
        <li className="flex-none">
          <PressLink href={allHref} className={cn('group', chip)} current={!current}>
            {allLabel}
          </PressLink>
        </li>
      ) : null}
      {categories.map((c) => (
        <li key={c.slug} className="flex-none">
          <PressLink href={hrefFor(c.slug)} className={cn('group', chip)} current={current === c.slug}>
            {c.name} <span className={count}>{c.courseCount}</span>
          </PressLink>
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------------- states

export type StateKind = 'empty' | 'noMatch' | 'error' | 'busy' | 'offline' | 'noPermission' | 'notFound';

/**
 * Every non-happy screen in one shape: an icon, a title that says what
 * happened, a body that says what to do, and one way forward.
 */
export function StateView({ kind, t, action }: { kind: StateKind; t: Strings; action?: { href: string; label: string } }) {
  const map: Record<StateKind, { title: string; body: string; Glyph: LucideIcon; warn: boolean }> = {
    empty: { title: t.emptyTitle, body: t.emptyBody, Glyph: Library, warn: false },
    noMatch: { title: t.noMatchTitle, body: t.noMatchBody, Glyph: SearchX, warn: false },
    error: { title: t.errorTitle, body: t.errorBody, Glyph: TriangleAlert, warn: true },
    busy: { title: t.busyTitle, body: t.busyBody, Glyph: TriangleAlert, warn: true },
    offline: { title: t.offlineTitle, body: t.offlineBody, Glyph: WifiOff, warn: false },
    noPermission: { title: t.noPermissionTitle, body: t.noPermissionBody, Glyph: Lock, warn: false },
    notFound: { title: t.notFoundTitle, body: t.notFoundBody, Glyph: BookOpen, warn: false },
  };
  const s = map[kind];
  const role = kind === 'error' || kind === 'busy' ? 'alert' : 'status';
  return (
    <Reveal className="mx-auto w-full max-w-2xl py-10 sm:py-14">
      <div role={role} data-state={kind} className="flex flex-col items-center rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center sm:px-12 sm:py-16">
        <span className={cn('mb-6 flex size-16 items-center justify-center rounded-[22px]', s.warn ? 'bg-highlight text-highlight-foreground' : 'bg-secondary text-secondary-foreground')}>
          <s.Glyph className="size-7" aria-hidden="true" />
        </span>
        <h2 className="text-balance text-2xl font-extrabold tracking-tight">{s.title}</h2>
        <p className="mt-2.5 max-w-md text-pretty text-muted-foreground">{s.body}</p>
        {action ? (
          <Button asChild className="mt-8">
            <a href={action.href}>{action.label}</a>
          </Button>
        ) : null}
      </div>
    </Reveal>
  );
}

// -------------------------------------------------------------- skeletons

/** A card skeleton: the same boxes the real card fills, at the same sizes. */
export function CardSkeleton() {
  return (
    <div className="flex h-full flex-col rounded-card border bg-card p-2 shadow-soft">
      <Skeleton className="aspect-[16/10] w-full rounded-[20px]" />
      <div className="flex flex-1 flex-col gap-2.5 px-2.5 pb-2.5 pt-4">
        <Skeleton className="h-4" width="90%" />
        <Skeleton className="h-4" width="60%" />
        <Skeleton className="mt-1 h-3.5" width="45%" />
        <Skeleton className="h-3" width="55%" />
        <Skeleton className="mt-3 h-6" width="34%" />
      </div>
    </div>
  );
}

export function CardSkeletons({ count = 8, layout = 'wide' }: { count?: number; layout?: keyof typeof gridClass }) {
  return (
    <ul className={cn('course-grid', gridClass[layout])} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="min-w-0">
          <CardSkeleton />
        </li>
      ))}
    </ul>
  );
}

export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}

export function SectionHead({ title, description, href, linkLabel, id }: { title: string; description?: string; href?: string; linkLabel?: string; id?: string }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        <h2 id={id} className="text-balance text-2xl font-extrabold tracking-tight sm:text-[28px]">
          {title}
        </h2>
        {description ? <p className="mt-1.5 text-pretty text-muted-foreground">{description}</p> : null}
      </div>
      {href && linkLabel ? (
        <a className="inline-flex flex-none items-center gap-1.5 rounded-button px-1 text-sm font-bold text-primary transition-colors hover:text-deep" href={href}>
          {linkLabel} <ArrowRight className="size-4" aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}
