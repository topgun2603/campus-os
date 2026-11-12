/**
 * The Campus Learn promotions: teachers who come here for a school job can
 * also teach from home, selling their own courses on Learn.
 *
 * Every claim is one Learn's teach page makes itself: free to start, any
 * subject in any language, every course reviewed, paid straight to the bank.
 * No earnings figures - nothing here promises an income. Each link goes
 * through /go/teach so the click is counted by placement (src/learn-promo.ts),
 * in a new tab so the job search the teacher came for stays open.
 */
import { ArrowRight, BookOpenCheck, CircleCheck, Clapperboard, GraduationCap, Landmark, Languages, ListChecks, ShieldCheck, Sparkles } from 'lucide-react';
import { promoHref, type Placement } from '../learn-promo.ts';
import { cn } from '../lib/cn.ts';
import { Button } from './button.tsx';

const POINTS = [
  [Sparkles, 'Free to start'],
  [Languages, 'Any subject, any language'],
  [ShieldCheck, 'Every course reviewed'],
] as const;

/**
 * The large promotion: a dark card, the pitch on the left and a still of a
 * teacher's studio on the right. `home` gives it the page's section scale.
 */
export function LearnFeature({ from, className }: { from: Placement; className?: string }) {
  const home = from === 'home';
  return (
    <div data-promo="learn" className={cn('learn-band relative isolate overflow-hidden rounded-[28px] shadow-[0_30px_70px_-30px_color-mix(in_srgb,var(--color-learn)_70%,transparent)] ring-1 ring-learn-cta/30', home ? 'p-7 sm:p-12 lg:p-14' : 'p-6 sm:p-8', className)}>
      <div className="grid-lines absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
      <div className="absolute -right-24 -top-24 -z-10 size-72 rounded-full bg-learn-cta/30 blur-3xl" aria-hidden="true" />
      <div className="absolute -bottom-32 -left-20 -z-10 size-80 rounded-full bg-learn-mint/15 blur-3xl" aria-hidden="true" />
      <div className={cn('grid grid-cols-1 items-center gap-8', home ? 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14' : 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]')}>
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-learn-cta px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-learn-cta-foreground">
            <GraduationCap className="size-3.5" aria-hidden="true" />
            Campus Learn · for teachers
          </p>
          <h2 className={cn('display mt-3 font-medium leading-[1.02] text-white', home ? 'text-[38px] sm:text-[58px]' : 'text-[30px] sm:text-[36px]')}>
            Teach from home. <em className="text-learn-cta">On your own time.</em>
          </h2>
          <p className={cn('mt-4 max-w-xl leading-relaxed text-white/75', home ? 'text-[17px]' : 'text-[15px]')}>
            Turn the lessons you already teach into online courses. Learners and parents across India buy them, and you are paid straight to your bank.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {POINTS.map(([Icon, label]) => (
              <li key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[13px] font-semibold text-white/90">
                <Icon className="size-3.5 text-learn-cta" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button asChild size="lg" className="group bg-learn-cta text-learn-cta-foreground shadow-[0_10px_28px_-8px_color-mix(in_srgb,var(--color-learn-cta)_75%,transparent)] hover:bg-learn-cta hover:brightness-105">
              <a href={promoHref(from)} target="_blank" rel="noopener nofollow">
                Open your free studio <span className="sr-only">(opens in a new tab)</span> <ArrowRight className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </a>
            </Button>
            <p className="text-[13px] text-white/55">Separate from your job applications.</p>
          </div>
        </div>
        <StudioStill className={home ? '' : 'max-md:hidden'} />
      </div>
    </div>
  );
}

/** The small promotion: a light card for the side of a job, or an empty search. */
export function LearnNote({ from, title, body, className }: { from: Placement; title: string; body: string; className?: string }) {
  return (
    <a
      href={promoHref(from)}
      target="_blank"
      rel="noopener nofollow"
      data-promo="learn"
      className={cn(
        'group relative flex gap-4 overflow-hidden rounded-card border border-learn/25 bg-learn-mint p-5 shadow-soft transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-learn/50 hover:shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-learn/40 sm:p-6',
        className,
      )}
    >
      <span className="absolute -right-10 -top-10 size-32 rounded-full bg-learn-cta/40 blur-2xl" aria-hidden="true" />
      <span className="relative grid size-12 flex-none place-items-center rounded-[16px] bg-learn text-white shadow-soft">
        <Clapperboard className="size-6" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-extrabold uppercase tracking-[0.16em] text-learn">Campus Learn · for teachers</span>
        <span className="mt-1 block text-lg font-bold leading-snug text-learn-deep">{title}</span>
        <span className="mt-1 block text-sm leading-relaxed text-learn-deep/75">{body}</span>
        <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-learn-cta px-3.5 py-1.5 text-sm font-bold text-learn-cta-foreground">
          Open your free studio <span className="sr-only">(opens in a new tab)</span> <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </span>
    </a>
  );
}

/** A still of a teacher's studio: a course taking shape. Illustration only. */
function StudioStill({ className }: { className?: string }) {
  const lessons = [
    [Clapperboard, 'Fractions, the easy way', 'Video · 12:40', true],
    [ListChecks, 'Practice: fractions', 'Quiz · 10 questions', true],
    [Clapperboard, 'Word problems', 'Video · recording', false],
  ] as const;
  return (
    <div className={cn('relative', className)} aria-hidden="true">
      <div className="rotate-[1.5deg] rounded-[24px] border border-white/10 bg-card p-5 text-foreground shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)] sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-learn text-white">
            <span className="display text-base font-bold">C8</span>
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold">Class 8 Maths</p>
            <p className="truncate text-[13px] text-muted-foreground">In Tamil · your studio</p>
          </div>
          <span className="ml-auto inline-flex flex-none items-center gap-1 rounded-full bg-learn-mint px-2.5 py-1 text-[11px] font-bold text-learn-mint-foreground">
            <BookOpenCheck className="size-3.5" />
            Draft
          </span>
        </div>
        <ul className="mt-5 space-y-2.5">
          {lessons.map(([Icon, title, meta, done]) => (
            <li key={title} className="flex items-center gap-3 rounded-[14px] border bg-background/60 px-3 py-2.5">
              <Icon className="size-4 flex-none text-learn" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{title}</span>
                <span className="block text-[12px] text-muted-foreground">{meta}</span>
              </span>
              {done ? <CircleCheck className="size-4 flex-none text-learn" /> : <span className="size-2 flex-none animate-pulse rounded-full bg-learn-cta" />}
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute -bottom-4 -left-3 flex -rotate-[2deg] items-center gap-2 rounded-full bg-learn-cta px-3.5 py-2 text-[13px] font-bold text-learn-cta-foreground shadow-card sm:-left-6">
        <Landmark className="size-4" />
        Paid to your bank
      </div>
    </div>
  );
}
