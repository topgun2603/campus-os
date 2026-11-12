/**
 * The home page: a cinematic hero - oversized editorial type, the search, the
 * network counted out loud and a stream of fresh openings - and below it a
 * calm, neat page: roles, the newest jobs, the schools hiring, how it works.
 */
import { ArrowRight, BadgeIndianRupee, CircleCheck, ShieldCheck, Sparkles } from 'lucide-react';
import type { Role } from '../careers-api.ts';
import { BOARD_LABEL, ROLE_LABEL } from '../labels.ts';
import type { HomeData } from '../load.ts';
import { jobListJsonLd, jsonLdText, websiteJsonLd } from '../seo.ts';
import { Button } from '../ui/button.tsx';
import { LearnFeature } from '../ui/learn-promo.tsx';
import { CountUp, FadeIn, LiftLink, Reveal, RiseWords, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { Band, Crest, Eyebrow, JobCard, JobCardSkeleton, PageWrap, SectionHeading, StateView, stateForReason } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { ChalkUnderline, GlowFrame, HeroStage, TurningWord } from './hero-fx.tsx';
import { HeroSearch, LiveStream } from './hero-parts.tsx';
import { Marquee } from './marquee.tsx';
import { ROLE_ICON } from './role-icons.ts';

/** The places the headline's turning word names, in turn. */
const TURNING = ['classroom', 'science lab', 'staff room', 'library'] as const;

const SUGGESTIONS = [
  { label: 'PGT Physics', href: '/jobs?q=PGT+Physics' },
  { label: 'Primary teacher', href: '/jobs?role=prt' },
  { label: 'Counsellor', href: '/jobs?role=counsellor' },
  { label: 'Bengaluru', href: '/jobs?city=Bengaluru' },
  { label: 'With housing', href: '/jobs?q=housing' },
];

export function HomeView({ data }: { data: HomeData }) {
  const { stats, latest, schools, now } = data;
  const jobs = latest.kind === 'ok' ? latest.data.items : [];
  const cities = latest.kind === 'ok' ? latest.data.facets.city.map((c) => c.value).sort() : [];
  const roles = latest.kind === 'ok' ? latest.data.facets.role : [];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(websiteJsonLd()) }} />
      {jobs.length > 0 ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jobListJsonLd(jobs)) }} /> : null}

      {/* ---------------------------------------------------------- hero */}
      <Band className="-mt-16 pt-16">
        <HeroStage />
        <PageWrap className="relative grid grid-cols-[minmax(0,1fr)] gap-12 pb-14 pt-12 sm:pt-20 lg:grid-cols-12 lg:gap-10 lg:pb-20 lg:pt-24">
          <div className="lg:col-span-7">
            <FadeIn>
              <p className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-white/15 bg-white/[0.08] py-1.5 pl-2 pr-4 text-[13px] font-semibold text-white/85 shadow-[0_0_40px_-8px_color-mix(in_srgb,var(--cta)_60%,transparent)] backdrop-blur-md">
                <span className="inline-flex items-center gap-2 rounded-full bg-cta px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-cta-foreground">
                  <span className="relative flex size-1.5">
                    <span className="absolute inset-0 rounded-full bg-cta-foreground motion-safe:animate-ping" />
                    <span className="relative size-1.5 rounded-full bg-cta-foreground" />
                  </span>
                  {stats.kind === 'ok' && stats.data.newThisWeek > 0 ? `${stats.data.newThisWeek} new this week` : 'Hiring now'}
                </span>
                For teachers and school staff
              </p>
            </FadeIn>
            <h1 className="display mt-7 text-[clamp(3.1rem,10.5vw,7.5rem)] font-medium leading-[0.92] text-white">
              <span className="sr-only">Your next classroom is waiting.</span>
              <span aria-hidden="true">
                <RiseWords delay={0.05}>Your next</RiseWords>{' '}
                <RiseWords delay={0.15}>
                  <TurningWord words={TURNING} />
                </RiseWords>{' '}
                <RiseWords delay={0.28} className="italic text-white">
                  <ChalkUnderline>is waiting.</ChalkUnderline>
                </RiseWords>
              </span>
            </h1>
            <FadeIn delay={0.4}>
              <p className="mt-7 max-w-xl text-[17px] leading-relaxed text-white/75 sm:text-lg">
                Teaching and school jobs at CBSE, ICSE and State-board schools across India. Every salary on show before you apply. One profile, two minutes, and every reply tracked.
              </p>
            </FadeIn>
            <FadeIn delay={0.5} className="mt-9">
              <HeroSearch cities={cities} suggestions={SUGGESTIONS} />
            </FadeIn>
          </div>
          <FadeIn delay={0.35} className="lg:col-span-5 lg:pt-6">
            {jobs.length > 0 ? (
              <GlowFrame>
                <LiveStream jobs={jobs} now={now} />
              </GlowFrame>
            ) : (
              <div className="rounded-[30px] border border-white/12 bg-white/[0.06] p-6 text-white/70 backdrop-blur-xl">
                <p className="text-sm">{latest.kind === 'ok' ? 'New openings will stream in here as schools post them.' : 'Fresh openings will appear here once we are back online.'}</p>
              </div>
            )}
          </FadeIn>
        </PageWrap>
        {stats.kind === 'ok' ? (
          <PageWrap className="relative">
            <dl className="grid grid-cols-2 border-t border-white/12 lg:grid-cols-4">
              {(
                [
                  ['Open positions', stats.data.openJobs],
                  ['Schools hiring', stats.data.schools],
                  ['Cities', stats.data.cities],
                  ['New this week', stats.data.newThisWeek],
                ] as const
              ).map(([label, value], i) => (
                <div key={label} className={`py-7 sm:py-9 ${i % 2 === 1 ? 'pl-6 sm:pl-10' : ''} ${i > 0 ? 'lg:border-l lg:border-white/12 lg:pl-10' : ''} ${i >= 2 ? 'max-lg:border-t max-lg:border-white/12' : ''} ${i % 2 === 1 ? 'max-lg:border-l max-lg:border-white/12' : ''}`}>
                  <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-white/55">{label}</dt>
                  <dd className="display text-glow-num mt-2 text-[44px] font-medium leading-none sm:text-[60px]">
                    <CountUp value={value} />
                  </dd>
                </div>
              ))}
            </dl>
          </PageWrap>
        ) : null}
        {cities.length > 0 ? (
          <div className="border-t border-white/10 py-5">
            <Marquee items={cities.flatMap((c, i) => (i % 4 === 1 ? [c, BOARD_LABEL.cbse] : i % 4 === 3 ? [c, BOARD_LABEL.icse] : [c]))} />
          </div>
        ) : null}
      </Band>

      {latest.kind !== 'ok' ? (
        <PageWrap>
          <StateView kind={latest.kind === 'error' ? stateForReason(latest.reason) : latest.kind === 'noPermission' ? 'noPermission' : 'error'} action={{ href: '/', label: 'Try again' }} />
        </PageWrap>
      ) : jobs.length === 0 ? (
        <PageWrap>
          <StateView kind="empty" />
        </PageWrap>
      ) : (
        <>
          {/* ------------------------------------------------------ roles */}
          <section className="py-20 sm:py-28" aria-labelledby="roles-h">
            <PageWrap>
              <Reveal>
                <SectionHeading
                  id="roles-h"
                  eyebrow="Browse by role"
                  title={
                    <>
                      From the board-exam classroom <em className="text-primary">to the bus depot.</em>
                    </>
                  }
                  body="Schools hire far more than teachers. Every role here is posted by the school itself."
                  action={
                    <Button asChild variant="outline">
                      <a href="/jobs">
                        All openings <ArrowRight aria-hidden="true" />
                      </a>
                    </Button>
                  }
                />
              </Reveal>
              <StaggerGrid className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                {roles.slice(0, 8).map((r) => {
                  const role = r.value as Role;
                  const Icon = ROLE_ICON[role];
                  return (
                    <StaggerItem key={r.value}>
                      <LiftLink
                        href={`/jobs?role=${r.value}`}
                        className="group flex h-full flex-col gap-5 rounded-card border bg-card p-5 shadow-soft outline-none transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:p-6"
                      >
                        <span className="grid size-12 place-items-center rounded-[16px] bg-accent text-accent-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                          <Icon className="size-6" aria-hidden="true" strokeWidth={1.8} />
                        </span>
                        <span className="mt-auto">
                          <span className="block text-[15px] font-bold leading-snug sm:text-base">{ROLE_LABEL[role]}</span>
                          <span className="mt-1 block text-sm text-muted-foreground">
                            {r.count} {r.count === 1 ? 'opening' : 'openings'}
                          </span>
                        </span>
                      </LiftLink>
                    </StaggerItem>
                  );
                })}
              </StaggerGrid>
            </PageWrap>
          </section>

          {/* ------------------------------------------------------ fresh */}
          <section className="border-y bg-card py-20 sm:py-28" aria-labelledby="fresh-h">
            <PageWrap>
              <Reveal>
                <SectionHeading
                  id="fresh-h"
                  eyebrow="Fresh this week"
                  title="Posted in the last few days"
                  body="Schools reply fastest in the first week. These are the newest on the board."
                  action={
                    <Button asChild variant="outline">
                      <a href="/jobs?sort=newest">
                        See the newest <ArrowRight aria-hidden="true" />
                      </a>
                    </Button>
                  }
                />
              </Reveal>
              <StaggerGrid className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
                {jobs.slice(0, 6).map((job) => (
                  <StaggerItem key={job.id}>
                    <JobCard job={job} now={now} />
                  </StaggerItem>
                ))}
              </StaggerGrid>
            </PageWrap>
          </section>

          {/* ---------------------------------------------------- schools */}
          {schools.kind === 'ok' && schools.data.items.length > 0 ? (
            <section id="schools" className="scroll-mt-20 py-20 sm:py-28" aria-labelledby="schools-h">
              <PageWrap>
                <Reveal>
                  <SectionHeading
                    id="schools-h"
                    eyebrow="Schools hiring now"
                    title={
                      <>
                        Real schools. <em className="text-primary">Real staffrooms.</em>
                      </>
                    }
                    body="Only schools on the Campus network can post, and every one is verified before its first job goes live."
                  />
                </Reveal>
                <StaggerGrid className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
                  {[...schools.data.items]
                    .sort((a, b) => b.openJobs - a.openJobs)
                    .map((s) => (
                      <StaggerItem key={s.slug}>
                        <LiftLink
                          href={`/schools/${s.slug}`}
                          className="group flex h-full items-center gap-4 rounded-card border bg-card p-4 shadow-soft outline-none transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/40"
                        >
                          <Crest school={s} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-bold transition-colors group-hover:text-primary">{s.name}</span>
                            <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                              {s.city} · {BOARD_LABEL[s.board]}
                            </span>
                          </span>
                          <span className="flex-none rounded-full bg-accent px-2.5 py-1 text-xs font-bold tabular-nums text-accent-foreground">{s.openJobs}</span>
                        </LiftLink>
                      </StaggerItem>
                    ))}
                </StaggerGrid>
              </PageWrap>
            </section>
          ) : null}
        </>
      )}

      {/* --------------------------------------------------------- how */}
      <section id="how" className="scroll-mt-20 border-t bg-card py-20 sm:py-28" aria-labelledby="how-h">
        <PageWrap className="grid grid-cols-1 gap-14 lg:grid-cols-2 lg:items-center">
          <div>
            <Reveal>
              <Eyebrow>How it works</Eyebrow>
              <h2 id="how-h" className="display mt-3 text-[36px] font-semibold leading-[1.02] sm:text-[52px]">
                Apply once. <em className="text-primary">Know where you stand.</em>
              </h2>
            </Reveal>
            <ol className="mt-10 space-y-8">
              {[
                ['Build one profile', 'Your subjects, boards, qualifications and resume, once. Schools see a clean, complete picture of you – no twelve-page forms.'],
                ['Apply in two minutes', 'Answer the school’s own questions, add a note, send. A double tap never sends twice.'],
                ['Track every reply', 'Viewed, shortlisted, interview, offer: each step lands on your timeline the moment the school takes it.'],
              ].map(([title, body], i) => (
                <Reveal key={title} delay={i * 0.08}>
                  <li className="flex gap-6">
                    <span className="display w-14 flex-none text-[44px] font-medium leading-none text-primary/25">0{i + 1}</span>
                    <span>
                      <span className="block text-lg font-bold">{title}</span>
                      <span className="mt-1.5 block text-[15px] leading-relaxed text-muted-foreground">{body}</span>
                    </span>
                  </li>
                </Reveal>
              ))}
            </ol>
          </div>
          <Reveal delay={0.1}>
            <TimelinePreview />
          </Reveal>
        </PageWrap>
      </section>

      {/* ----------------------------------------------------- promises */}
      <section className="py-16 sm:py-20" aria-label="Our promises">
        <PageWrap>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              [BadgeIndianRupee, 'Salary on every posting', 'No “as per norms”. Every job shows its monthly band before you apply.'],
              [ShieldCheck, 'Verified schools only', 'Only schools on the Campus network post, and each is checked first.'],
              [Sparkles, 'Free for candidates', 'No fees, no agents, no premium tier. Ever.'],
            ].map(([Icon, title, body]) => {
              const I = Icon as typeof ShieldCheck;
              return (
                <li key={title as string} className="flex gap-4 rounded-card border bg-card p-6 shadow-soft">
                  <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-highlight text-highlight-foreground">
                    <I className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-bold">{title as string}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{body as string}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </PageWrap>
      </section>

      {/* ------------------------------------------- teach from home */}
      <section className="pb-16 sm:pb-24" aria-label="Teach on Campus Learn">
        <PageWrap>
          <Reveal>
            <LearnFeature from="home" />
          </Reveal>
        </PageWrap>
      </section>

      {/* ---------------------------------------------------- final cta */}
      <Band className="mx-auto mb-0 py-20 sm:py-28">
        <PageWrap className="relative flex flex-col items-start gap-8 lg:flex-row lg:items-end lg:justify-between">
          <h2 className="display max-w-3xl text-[40px] font-medium leading-[0.98] text-white sm:text-[64px]">
            The best schools in India are hiring <em className="text-cta">this term.</em>
          </h2>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="cta" size="lg" className="shadow-glow">
              <a href="/sign-in?next=/me">
                Build your profile <ArrowRight aria-hidden="true" />
              </a>
            </Button>
            <Button asChild variant="outline" size="lg" className="border-white/25 bg-transparent text-white hover:border-white/50 hover:bg-white/10 hover:text-white">
              <a href="/jobs">Browse jobs</a>
            </Button>
          </div>
        </PageWrap>
      </Band>
    </>
  );
}

/** A still from the candidate's own timeline: what "track every reply" looks like. */
function TimelinePreview() {
  const steps = [
    ['Sent', 'Mon, 9:12 am', true],
    ['Viewed by school', 'Tue, 11:40 am', true],
    ['Shortlisted', 'Thu, 4:05 pm', true],
    ['Demo class & interview', 'Sat, 10:30 am', false],
  ] as const;
  return (
    <div className="relative">
      <div className="absolute -inset-4 -z-10 rounded-[40px] bg-[radial-gradient(circle_at_70%_20%,color-mix(in_srgb,var(--cta)_22%,transparent),transparent_60%),radial-gradient(circle_at_20%_90%,color-mix(in_srgb,var(--primary)_18%,transparent),transparent_60%)]" aria-hidden="true" />
      <div className="rounded-[30px] border bg-card p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-4">
          <span className="crest-4 grid size-12 place-items-center rounded-[16px] text-lg font-bold text-white">
            <span className="display">KI</span>
          </span>
          <div>
            <p className="font-bold">ISC Computer Science Teacher</p>
            <p className="text-sm text-muted-foreground">Kaveri International School · Bengaluru</p>
          </div>
        </div>
        <ol className="mt-7 space-y-0">
          {steps.map(([label, when, done], i) => (
            <li key={label} className="relative flex gap-4 pb-6 last:pb-0">
              {i < steps.length - 1 ? <span className={`absolute left-[13px] top-7 h-[calc(100%-20px)] w-0.5 ${done ? 'bg-primary' : 'bg-border'}`} aria-hidden="true" /> : null}
              <span className={`relative grid size-7 flex-none place-items-center rounded-full ${done ? 'bg-primary text-primary-foreground' : 'border-2 border-cta bg-highlight'}`}>
                {done ? <CircleCheck className="size-4" aria-hidden="true" /> : <span className="size-2 rounded-full bg-cta" />}
              </span>
              <span className="pt-0.5">
                <span className="block text-[15px] font-bold">{label}</span>
                <span className="text-sm text-muted-foreground">{when}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The home page while it loads: the same hero and grid, breathing. */
export function HomeSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="grid grid-cols-[minmax(0,1fr)] gap-12 pb-20 pt-14 sm:pt-20 lg:grid-cols-12 lg:pt-24">
          <div className="space-y-6 lg:col-span-7">
            <Skeleton className="h-4 w-48 bg-white/10" />
            <Skeleton className="h-[clamp(9rem,28vw,20rem)] w-full rounded-[28px] bg-white/10" />
            <Skeleton className="h-16 w-full rounded-[28px] bg-white/10" />
          </div>
          <Skeleton className="h-80 rounded-[30px] bg-white/10 lg:col-span-5" />
        </PageWrap>
      </Band>
      <PageWrap className="grid grid-cols-1 gap-5 py-20 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <JobCardSkeleton key={i} />
        ))}
      </PageWrap>
    </>
  );
}
