/**
 * The course screens' pieces that only draw (S4-PUB-06): the course list and
 * its empty state, the review status, the checklist, the fee preview, a
 * lesson's film state, and the skeletons that mirror each page so nothing
 * shifts when data lands.
 *
 * Pure, like views.tsx, so the tests render each with react-dom/server. The
 * client half (courses-app.tsx) holds the state and the handlers.
 */
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Check,
  CircleAlert,
  CircleDashed,
  Clock3,
  Eye,
  FilePenLine,
  Film,
  Globe2,
  Hourglass,
  IndianRupee,
  Layers,
  ListChecks,
  LoaderCircle,
  PauseCircle,
  PencilLine,
  Rocket,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { coverIndex, monogram } from '../market.ts';
import { Spinner } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { CourseStrings } from './course-strings.ts';
import type { Category, Check as ReadyCheck, CourseBadge, StudioCourseCard, StudioReview, VideoState } from './course.ts';
import { badgeOf, feePreview, languageName, PREVIEW_FEE_BP, PREVIEW_FEE_GST_BP, priceText } from './course.ts';
import { rupees } from '@campus-os/authoring';

// ------------------------------------------------------------------ badges

const BADGE_LOOK: Record<CourseBadge, { Icon: LucideIcon; cls: string }> = {
  draft: { Icon: FilePenLine, cls: 'border-border bg-card text-foreground' },
  inReview: { Icon: Hourglass, cls: 'border-transparent bg-highlight text-highlight-foreground' },
  live: { Icon: BadgeCheck, cls: 'border-transparent bg-primary text-primary-foreground' },
  rejected: { Icon: CircleAlert, cls: 'border-transparent bg-cta text-cta-foreground' },
  changed: { Icon: PencilLine, cls: 'border-transparent bg-highlight text-highlight-foreground' },
  withdrawn: { Icon: PauseCircle, cls: 'border-border bg-muted text-muted-foreground' },
};

export function CourseBadgeChip({ cs, badge, className }: { cs: CourseStrings; badge: CourseBadge; className?: string }) {
  const { Icon, cls } = BADGE_LOOK[badge];
  return (
    <span data-badge={badge} className={cn('inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-button border px-3 py-1 text-[13px] font-bold [&_svg]:size-3.5', cls, className)}>
      <Icon aria-hidden="true" />
      {cs.badge[badge]}
    </span>
  );
}

// ------------------------------------------------------------------- cover

/** A course's face in the studio: its brand palette and monogram, as on the marketplace. */
export function StudioCover({ id, title, className, big = false }: { id: string; title: string; className?: string; big?: boolean }) {
  return (
    <div className={cn('relative isolate overflow-hidden text-white', `cover-${coverIndex(id)}`, className)} aria-hidden="true">
      <svg className="absolute inset-0 -z-10 size-full" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
        <circle cx="172" cy="16" r="48" fill="rgba(255,255,255,0.10)" />
        <circle cx="18" cy="122" r="56" fill="rgba(255,255,255,0.08)" />
        <path d="M0 88 Q50 62 100 84 T200 76" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
      </svg>
      <span className={cn('absolute bottom-2.5 left-3.5 font-extrabold tracking-tight text-white/95', big ? 'text-4xl' : 'text-2xl')}>{monogram(title || '?')}</span>
    </div>
  );
}

// -------------------------------------------------------------- the list

export function CourseCardView({ cs, course, categories }: { cs: CourseStrings; course: StudioCourseCard; categories: Category[] }) {
  const category = categories.find((c) => c.slug === course.categorySlug)?.name;
  return (
    <a
      href={`/studio/courses/${course.id}`}
      data-course={course.id}
      className="group flex h-full flex-col overflow-hidden rounded-card border bg-card shadow-soft outline-none transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/40"
    >
      <div className="relative">
        <StudioCover id={course.id} title={course.title} big className="aspect-[16/8]" />
        <CourseBadgeChip cs={cs} badge={badgeOf(course.review)} className="absolute left-3 top-3 shadow-soft" />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2 text-pretty text-lg font-extrabold leading-snug tracking-tight">{course.title}</h3>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Film className="size-3.5" aria-hidden="true" />
            {cs.lessons(course.lessonCount)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Globe2 className="size-3.5" aria-hidden="true" />
            {languageName(course.language)}
          </span>
          {category ? (
            <span className="inline-flex items-center gap-1.5">
              <Layers className="size-3.5" aria-hidden="true" />
              {category}
            </span>
          ) : null}
        </p>
        <div className="mt-auto flex items-center justify-between gap-3 pt-5">
          {course.pricePaise !== null ? (
            <span className="text-xl font-extrabold tabular-nums tracking-tight">{priceText(course.pricePaise)}</span>
          ) : (
            <span className="text-sm font-semibold text-muted-foreground">{cs.noPriceYet}</span>
          )}
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-primary">
            {cs.editCourse}
            <ArrowRight className="size-4" aria-hidden="true" />
          </span>
        </div>
      </div>
    </a>
  );
}

export function CoursesHead({ cs, action }: { cs: CourseStrings; action?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
      <div className="min-w-0">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{cs.coursesTitle}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{cs.coursesBody}</p>
      </div>
      {action}
    </header>
  );
}

export function CoursesGrid({ cs, courses, categories }: { cs: CourseStrings; courses: StudioCourseCard[]; categories: Category[] }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" data-state="ready">
      {courses.map((c) => (
        <li key={c.id} className="min-w-0">
          <CourseCardView cs={cs} course={c} categories={categories} />
        </li>
      ))}
    </ul>
  );
}

/** No courses yet: the whole page invites the first one. */
export function CoursesEmpty({ cs, action }: { cs: CourseStrings; action: ReactNode }) {
  const steps: [LucideIcon, string][] = [
    [Layers, cs.emptyStep1],
    [UploadCloud, cs.emptyStep2],
    [Rocket, cs.emptyStep3],
  ];
  return (
    <section data-state="empty" className="relative isolate overflow-hidden rounded-card border bg-card px-6 py-12 text-center shadow-soft sm:px-12 sm:py-16">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-40 bg-gradient-to-b from-secondary to-transparent" aria-hidden="true" />
      <div className="mx-auto mb-7 flex w-fit items-end gap-2" aria-hidden="true">
        <span className="cover-2 flex h-16 w-12 -rotate-6 items-end rounded-[14px] p-1.5 shadow-soft">
          <span className="h-1.5 w-6 rounded-full bg-white/70" />
        </span>
        <span className="cover-0 flex h-20 w-16 items-center justify-center rounded-[16px] text-white shadow-card">
          <BookOpen className="size-7" />
        </span>
        <span className="cover-4 flex h-16 w-12 rotate-6 items-end rounded-[14px] p-1.5 shadow-soft">
          <span className="h-1.5 w-6 rounded-full bg-white/70" />
        </span>
      </div>
      <h2 className="text-balance text-2xl font-extrabold tracking-tight sm:text-[28px]">{cs.emptyTitle}</h2>
      <p className="mx-auto mt-3 max-w-lg text-pretty text-muted-foreground sm:text-[17px]">{cs.emptyBody}</p>
      <ol className="mx-auto mt-8 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
        {steps.map(([Icon, label], i) => (
          <li key={label} className="flex items-center gap-3 rounded-[18px] border bg-background/60 px-4 py-3">
            <span className="flex size-9 flex-none items-center justify-center rounded-[12px] bg-secondary text-secondary-foreground">
              <Icon className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="text-sm font-bold">
              <span className="mr-1 tabular-nums text-muted-foreground">{i + 1}.</span>
              {label}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-9 flex justify-center">{action}</div>
    </section>
  );
}

// ---------------------------------------------------------- lesson state

const VIDEO_LOOK: Record<VideoState, { Icon: LucideIcon; cls: string; spin?: boolean }> = {
  ready: { Icon: Check, cls: 'bg-secondary text-secondary-foreground' },
  processing: { Icon: LoaderCircle, cls: 'bg-highlight text-highlight-foreground', spin: true },
  awaiting_upload: { Icon: Clock3, cls: 'bg-muted text-muted-foreground' },
  errored: { Icon: TriangleAlert, cls: 'bg-destructive/10 text-destructive' },
};

/** Where a lesson's film stands, as a small chip. */
export function VideoChip({ cs, state }: { cs: CourseStrings; state: VideoState }) {
  const { Icon, cls, spin } = VIDEO_LOOK[state];
  return (
    <span data-video={state} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-button px-2.5 py-1 text-xs font-bold', cls)}>
      {spin ? <Spinner className="[&_svg]:size-3.5" /> : <Icon className="size-3.5" aria-hidden="true" />}
      {cs.video[state]}
    </span>
  );
}

// ------------------------------------------------------------ the review

const REVIEW_LOOK: Record<StudioReview['state'], { Icon: LucideIcon; tile: string }> = {
  not_submitted: { Icon: CircleDashed, tile: 'bg-muted text-foreground/70' },
  pending: { Icon: Eye, tile: 'bg-highlight text-highlight-foreground' },
  approved: { Icon: BadgeCheck, tile: 'bg-primary text-primary-foreground' },
  rejected: { Icon: CircleAlert, tile: 'bg-cta text-cta-foreground' },
  changed: { Icon: PencilLine, tile: 'bg-highlight text-highlight-foreground' },
  withdrawn: { Icon: PauseCircle, tile: 'bg-muted text-foreground/70' },
};

export const dateOf = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

/** The reviewer's note, wherever it is shown. Their words, as written. */
export function ReviewerNote({ cs, note, className }: { cs: CourseStrings; note: string; className?: string }) {
  return (
    <div role="note" className={cn('rounded-[20px] border border-cta/60 bg-cta/15 px-5 py-4', className)}>
      <p className="text-xs font-bold uppercase tracking-[0.1em] text-foreground/70">{cs.reviewerNote}</p>
      <p className="mt-1.5 whitespace-pre-line text-pretty font-medium leading-relaxed" data-review-note>
        {note}
      </p>
    </div>
  );
}

export function ReviewStatusCard({ cs, review, action }: { cs: CourseStrings; review: StudioReview | null; action?: ReactNode }) {
  const state = review?.state ?? 'not_submitted';
  const { Icon, tile } = REVIEW_LOOK[state];
  const submitted = dateOf(review?.submittedAt ?? null);
  const reviewed = dateOf(review?.reviewedAt ?? null);
  return (
    <section aria-labelledby="review-h" data-review={state} className="rounded-card border bg-card p-6 shadow-soft sm:p-7">
      <div className="flex flex-wrap items-start gap-5">
        <span className={cn('flex size-14 flex-none items-center justify-center rounded-[18px]', tile)}>
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{cs.reviewTitle}</p>
          <h2 id="review-h" className="mt-1 text-2xl font-extrabold tracking-tight">
            {cs.review[state]}
          </h2>
          <p className="mt-1.5 max-w-2xl text-pretty leading-relaxed text-muted-foreground">{cs.reviewBody[state]}</p>
          {submitted || reviewed ? (
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold text-muted-foreground">
              {submitted ? <span>{cs.submittedOn(submitted)}</span> : null}
              {reviewed && state !== 'pending' ? <span>{cs.reviewedOn(reviewed)}</span> : null}
            </p>
          ) : null}
        </div>
      </div>
      {state === 'rejected' && review?.note ? <ReviewerNote cs={cs} note={review.note} className="mt-6" /> : null}
      {action ? <div className="mt-6 flex flex-wrap gap-3 border-t pt-6">{action}</div> : null}
    </section>
  );
}

const CHECK_ICON: Record<ReadyCheck['key'], LucideIcon> = {
  details: FilePenLine,
  category: Layers,
  lessons: Film,
  videos: Sparkles,
  price: IndianRupee,
  kyc: ShieldCheck,
};

/** The checklist that decides whether the course can go to review. */
export function ChecklistCard({ cs, checks, fix }: { cs: CourseStrings; checks: ReadyCheck[]; fix?: (check: ReadyCheck) => ReactNode }) {
  const done = checks.filter((c) => c.done).length;
  return (
    <section aria-labelledby="checklist-h" className="rounded-card border bg-card p-6 shadow-soft sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="checklist-h" className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight">
          <ListChecks className="size-5 text-primary" aria-hidden="true" />
          {cs.checklistTitle}
        </h2>
        <span className="text-sm font-semibold tabular-nums text-muted-foreground">{cs.stepsDone(done, checks.length)}</span>
      </div>
      <p className="mt-1.5 text-pretty text-[15px] text-muted-foreground">{cs.checklistBody}</p>
      <div className="mt-5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={checks.length} aria-valuenow={done} aria-label={cs.checklistTitle}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${(done / checks.length) * 100}%` }} />
      </div>
      <ul className="mt-5 grid gap-2.5">
        {checks.map((c) => {
          const Icon = CHECK_ICON[c.key];
          return (
            <li key={c.key} data-check={c.key} data-done={c.done} className={cn('flex items-center gap-3.5 rounded-[18px] border px-4 py-3', c.done ? 'bg-card' : 'border-dashed bg-muted/40')}>
              <span
                className={cn(
                  'flex size-9 flex-none items-center justify-center rounded-full border-2',
                  c.done ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground',
                )}
                aria-hidden="true"
              >
                {c.done ? <Check className="size-4" strokeWidth={3} /> : <Icon className="size-4" />}
              </span>
              <span className={cn('min-w-0 flex-1 text-[15px] font-semibold', c.done && 'text-muted-foreground')}>
                <span className="sr-only">{c.done ? '✓ ' : '○ '}</span>
                {cs.check[c.key]}
              </span>
              {!c.done && fix ? fix(c) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// -------------------------------------------------------------- the money

/** One sale, line by line, as the creator types a price. */
export function FeePreviewCard({ cs, pricePaise }: { cs: CourseStrings; pricePaise: number | null }) {
  const p = feePreview(pricePaise ?? 0);
  const pct = (bp: number) => String(bp / 100);
  const row = (label: ReactNode, value: string, tone: 'plain' | 'minus' = 'plain') => (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-[15px] text-muted-foreground">{label}</dt>
      <dd className={cn('font-semibold tabular-nums', tone === 'minus' && 'text-foreground/80')}>{value}</dd>
    </div>
  );
  return (
    <section aria-labelledby="preview-h" data-preview={pricePaise ?? 'none'} className="flex flex-col rounded-card bg-ink p-6 text-white shadow-card sm:p-7">
      <h2 id="preview-h" className="text-xs font-bold uppercase tracking-[0.14em] text-white/60">
        {cs.previewTitle}
      </h2>
      <dl className="mt-3 divide-y divide-white/12 [&_dt]:text-white/70 [&_dd]:text-white">
        {row(cs.learnerPays, rupees(p.learnerPays))}
        {row(cs.platformFee(pct(PREVIEW_FEE_BP)), `− ${rupees(p.fee)}`, 'minus')}
        {row(cs.feeGst(pct(PREVIEW_FEE_GST_BP)), `− ${rupees(p.feeGst)}`, 'minus')}
      </dl>
      <div className="mt-2 flex items-end justify-between gap-4 rounded-[18px] bg-white/8 px-4 py-4">
        <span className="text-sm font-bold text-white/80">{cs.youReceive}</span>
        <span className="text-[32px] font-extrabold leading-none tabular-nums tracking-tight text-cta" data-receive>
          {rupees(p.youReceive)}
        </span>
      </div>
      <p className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-white/70">
        <BadgeCheck className="mt-0.5 size-4 flex-none text-cta" aria-hidden="true" />
        {cs.noGst}
      </p>
      <p className="mt-2 text-[12px] leading-relaxed text-white/50">{cs.previewNote}</p>
    </section>
  );
}

// ------------------------------------------------------------ skeletons

export function CoursesSkeleton({ cs }: { cs: CourseStrings }) {
  return (
    <div aria-busy="true" aria-live="polite" data-state="loading">
      <span className="sr-only">{cs.loading}</span>
      <div aria-hidden="true">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-9" width="40%" />
            <Skeleton className="mt-3 h-4" width="70%" />
          </div>
          <Skeleton className="h-11 w-36 rounded-button" />
        </div>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="overflow-hidden rounded-card border bg-card">
              <Skeleton className="aspect-[16/8] w-full rounded-none" />
              <div className="p-5">
                <Skeleton className="h-5" width="80%" />
                <Skeleton className="mt-3 h-3.5" width="55%" />
                <Skeleton className="mt-7 h-6" width="30%" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The builder's skeleton: the header, the tabs and the curriculum card, in their places. */
export function BuilderSkeleton({ cs }: { cs: CourseStrings }) {
  return (
    <div aria-busy="true" aria-live="polite" data-state="loading">
      <span className="sr-only">{cs.loadingCourse}</span>
      <div aria-hidden="true">
        <Skeleton className="h-4 w-28" />
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Skeleton className="size-16 rounded-[18px]" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-8" width="55%" />
            <Skeleton className="mt-3 h-4" width="30%" />
          </div>
          <Skeleton className="h-11 w-48 rounded-button" />
        </div>
        <Skeleton className="mt-6 h-2 w-full rounded-full" />
        <div className="mt-6 flex gap-2 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-32 flex-none rounded-button" />
          ))}
        </div>
        <div className="mt-6 rounded-card border bg-card p-6 sm:p-7">
          <Skeleton className="h-6" width="30%" />
          <Skeleton className="mt-3 h-4" width="60%" />
          {[0, 1].map((i) => (
            <div key={i} className="mt-6 rounded-[20px] border p-4">
              <Skeleton className="h-5" width="40%" />
              <Skeleton className="mt-4 h-14 w-full rounded-[14px]" />
              <Skeleton className="mt-2.5 h-14 w-full rounded-[14px]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
