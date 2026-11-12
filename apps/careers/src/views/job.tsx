/**
 * A job: the band with the school's crest and the facts that decide whether to
 * read on, then the posting itself beside a sticky apply card (a bar along the
 * bottom on phones), and JobPosting structured data for search engines.
 */
import { ArrowLeft, ArrowRight, BadgeIndianRupee, BookOpenText, Building2, CalendarClock, CircleCheck, Clock, GraduationCap, Languages, MapPin, Users } from 'lucide-react';
import { experienceText, fitJobOf, postedAgo, rupees, salaryText } from '../careers-api.ts';
import { BOARD_LABEL, CAMPUS_LABEL, MEDIUM_LABEL, PERK_LABEL, PUPILS_LABEL, ROLE_LABEL, TRAINING_NAME, TYPE_LABEL } from '../labels.ts';
import type { JobData } from '../load.ts';
import { jobPostingJsonLd, jsonLdText } from '../seo.ts';
import { FitPanel } from '../candidate/fit.tsx';
import { ReportJob } from '../candidate/report-job.tsx';
import { Button } from '../ui/button.tsx';
import { LearnNote } from '../ui/learn-promo.tsx';
import { FadeIn, Reveal } from '../ui/motion.tsx';
import { Band, Crest, JobCard, PageWrap, StateView, stateForReason } from '../ui/parts.tsx';
import { PERK_ICON } from '../ui/perk-icons.ts';
import { Skeleton } from '../ui/skeleton.tsx';

const joined = (keys: string[], labels: Record<string, string>): string => keys.map((k) => labels[k] ?? k).join(', ');

const daysLeft = (iso: string | null, now: number): number | null => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000)) : null);

function List({ items, tone = 'primary' }: { items: string[]; tone?: 'primary' | 'cta' }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-foreground/85">
          <CircleCheck className={`mt-0.5 size-5 flex-none ${tone === 'cta' ? 'text-highlight-foreground' : 'text-primary'}`} aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function JobView({ data }: { data: JobData }) {
  const { job: loaded, more, now } = data;
  if (loaded.kind !== 'ok') {
    return (
      <>
        <Band className="-mt-16 h-44 pt-16" />
        <PageWrap>
          {loaded.kind === 'notFound' ? (
            <StateView kind="notFound" title="This job has closed or moved" action={{ href: '/jobs', label: 'See open jobs' }} />
          ) : loaded.kind === 'noPermission' ? (
            <StateView kind="noPermission" title="This posting is paused" body="The school has paused this job for now. It may reopen; the rest of the board is open." action={{ href: '/jobs', label: 'See open jobs' }} />
          ) : (
            <StateView kind={stateForReason(loaded.reason)} action={{ href: '', label: 'Try again' }} />
          )}
        </PageWrap>
      </>
    );
  }
  const job = loaded.data;
  const left = daysLeft(job.closesAt, now);
  const applyHref = `/jobs/${job.slug}/apply`;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jobPostingJsonLd(job)) }} />
      <Band className="-mt-16 pt-16">
        <PageWrap className="relative pb-12 pt-8 sm:pb-16 sm:pt-10">
          <a href="/jobs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/65 transition-colors hover:text-white">
            <ArrowLeft className="size-4" aria-hidden="true" /> All jobs
          </a>
          <FadeIn className="mt-8 flex flex-col gap-6 sm:flex-row sm:items-end">
            <Crest school={job.school} size="lg" className="ring-4 ring-white/10" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-cta">{ROLE_LABEL[job.role]}</p>
              <h1 className="display mt-2 text-[36px] font-medium leading-[1.02] text-white sm:text-[56px]">{job.title}</h1>
              <p className="mt-3 text-[17px] text-white/75">
                <a href={`/schools/${job.school.slug}`} className="font-semibold text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-cta">
                  {job.school.name}
                </a>{' '}
                · {job.school.city}, {job.school.state}
              </p>
            </div>
          </FadeIn>
          <ul className="mt-8 flex flex-wrap gap-2.5" aria-label="At a glance">
            {[
              [BadgeIndianRupee, `${salaryText(job.salary)} a month`],
              [GraduationCap, experienceText(job.experience)],
              [Clock, TYPE_LABEL[job.type]],
              [MapPin, BOARD_LABEL[job.school.board]],
              [Users, `${job.openings} ${job.openings === 1 ? 'opening' : 'openings'}`],
            ].map(([Icon, text]) => {
              const I = Icon as typeof Clock;
              return (
                <li key={text as string} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-4 py-2 text-sm font-semibold text-white/90 backdrop-blur">
                  <I className="size-4 text-cta" aria-hidden="true" /> {text as string}
                </li>
              );
            })}
          </ul>
        </PageWrap>
      </Band>

      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-10 py-10 pb-32 sm:py-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14 lg:pb-20">
        {/* Phones: the fit comes first, in a slot held for a signed-in candidate; signed-out visitors get nothing here. */}
        <FitPanel job={fitJobOf(job)} slug={job.slug} quiet className="lg:hidden" />
        <article className="min-w-0 space-y-12">
          <Reveal>
            <p className="display text-[24px] font-normal leading-snug text-foreground sm:text-[28px]">{job.summary}</p>
          </Reveal>
          <Reveal>
            <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">What you will do</h2>
            <div className="mt-5">
              <List items={job.responsibilities} />
            </div>
          </Reveal>
          <Reveal>
            <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">What we are looking for</h2>
            <div className="mt-5">
              <List items={job.requirements} />
            </div>
          </Reveal>
          <Reveal>
            <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">At a glance</h2>
            <dl className="mt-5 grid gap-px overflow-hidden rounded-card border bg-border sm:grid-cols-3">
              {[
                [Languages, 'Medium', joined(job.mediums, MEDIUM_LABEL)],
                [Building2, 'Campus', CAMPUS_LABEL[job.campus as keyof typeof CAMPUS_LABEL] ?? job.campus],
                [Users, 'School', PUPILS_LABEL[job.pupils as keyof typeof PUPILS_LABEL] ?? job.pupils],
              ].map(([Icon, k, v]) => {
                const I = Icon as typeof Clock;
                return (
                  <div key={k as string} className="bg-card p-5">
                    <dt className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <I className="size-3.5" aria-hidden="true" /> {k as string}
                    </dt>
                    <dd className="mt-1.5 text-[15px] font-semibold">{v as string}</dd>
                  </div>
                );
              })}
            </dl>
          </Reveal>
          {job.requiredTraining.length > 0 ? (
            <Reveal>
              <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Requires</h2>
              <ul className="mt-5 flex flex-wrap gap-2">
                {job.requiredTraining.map((t) => (
                  <li key={t} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-accent-foreground">
                    <BookOpenText className="size-3.5" aria-hidden="true" /> {TRAINING_NAME[t as keyof typeof TRAINING_NAME] ?? t}
                  </li>
                ))}
              </ul>
            </Reveal>
          ) : null}
          <Reveal>
            <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-primary">What you get</h2>
            {job.perkKeys.length > 0 ? (
              <ul className="mt-5 flex flex-wrap gap-2">
                {job.perkKeys.map((k) => {
                  const Icon = PERK_ICON[k as keyof typeof PERK_ICON] ?? CircleCheck;
                  return (
                    <li key={k} className="inline-flex items-center gap-2 rounded-full border bg-card px-3.5 py-1.5 text-[13px] font-semibold">
                      <Icon className="size-4 text-primary" aria-hidden="true" /> {PERK_LABEL[k as keyof typeof PERK_LABEL] ?? k}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {job.benefits.map((b) => (
                <p key={b} className="flex items-start gap-3 rounded-[18px] bg-highlight/60 px-4 py-3.5 text-[14px] font-semibold text-highlight-foreground">
                  <CircleCheck className="mt-0.5 size-4 flex-none" aria-hidden="true" /> {b}
                </p>
              ))}
            </div>
          </Reveal>
          <Reveal>
            <dl className="grid gap-px overflow-hidden rounded-card border bg-border sm:grid-cols-2">
              {[
                ['Hours', job.hours],
                ['Start', job.startDate],
                ['Classes', job.level ?? 'Whole school'],
                ['Subject', job.subject ?? '—'],
              ].map(([k, v]) => (
                <div key={k} className="bg-card p-5">
                  <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{k}</dt>
                  <dd className="mt-1.5 text-[15px] font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
          <Reveal>
            <section className="rounded-card border bg-card p-6 shadow-soft sm:p-8" aria-labelledby="about-school">
              <div className="flex items-center gap-4">
                <Crest school={job.school} />
                <div>
                  <h2 id="about-school" className="text-lg font-bold">
                    About {job.school.name}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {BOARD_LABEL[job.school.board]} · {job.school.city}
                  </p>
                </div>
              </div>
              <div className="mt-5 space-y-3 text-[15px] leading-relaxed text-foreground/80">
                {job.about.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              <Button asChild variant="outline" className="mt-6">
                <a href={`/schools/${job.school.slug}`}>
                  See the school <ArrowRight aria-hidden="true" />
                </a>
              </Button>
            </section>
          </Reveal>
          <LearnNote
            from="job"
            title="Teaching from home, too?"
            body="Alongside a school job or between them, sell your own courses on Campus Learn, in any subject and any language. Free to start."
          />
          <ReportJob slug={job.slug} />
        </article>

        <aside className="max-lg:hidden" aria-label="Apply">
          <div className="sticky top-24">
            <ApplyCard salaryMin={job.salary.minMonthly} salaryMax={job.salary.maxMonthly} postedAt={job.postedAt} left={left} now={now} href={applyHref} schoolName={job.school.name} />
            <FitPanel job={fitJobOf(job)} slug={job.slug} className="mt-4 max-lg:hidden" />
          </div>
        </aside>
      </PageWrap>

      {more.length > 0 ? (
        <section className="border-t bg-card py-16 sm:py-20" aria-labelledby="more-h">
          <PageWrap>
            <h2 id="more-h" className="display text-[30px] font-semibold sm:text-[38px]">
              More at {job.school.name}
            </h2>
            <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {more.map((j) => (
                <li key={j.id}>
                  <JobCard job={j} now={now} />
                </li>
              ))}
            </ul>
          </PageWrap>
        </section>
      ) : null}

      {/* Phones: the apply card becomes a bar along the bottom. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 p-3 shadow-[0_-10px_30px_-12px_var(--shadow-tint)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <p className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Monthly</span>
            <span className="display block truncate text-xl font-semibold tabular-nums">{salaryText(job.salary)}</span>
          </p>
          <Button asChild variant="cta" size="lg" className="shadow-glow">
            <a href={applyHref}>
              Apply now <ArrowRight aria-hidden="true" />
            </a>
          </Button>
        </div>
      </div>
    </>
  );
}

function ApplyCard({ salaryMin, salaryMax, postedAt, left, now, href, schoolName }: { salaryMin: number; salaryMax: number; postedAt: string; left: number | null; now: number; href: string; schoolName: string }) {
  return (
    <div className="overflow-hidden rounded-[28px] border bg-card shadow-card">
      <div className="band relative p-6">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-white/60">Monthly salary</p>
        <p className="display mt-2 text-[38px] font-medium leading-none text-white tabular-nums">
          {rupees(salaryMin)}
          <span className="block text-[20px] text-white/60">to {rupees(salaryMax)}</span>
        </p>
      </div>
      <div className="space-y-5 p-6">
        <ul className="space-y-3 text-sm">
          <li className="flex items-center justify-between">
            <span className="text-muted-foreground">Posted</span>
            <span className="font-semibold">{postedAgo(postedAt, now)}</span>
          </li>
          {left !== null ? (
            <li className="flex items-center justify-between">
              <span className="text-muted-foreground">Applications close</span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CalendarClock className="size-4 text-primary" aria-hidden="true" /> in {left} {left === 1 ? 'day' : 'days'}
              </span>
            </li>
          ) : null}
          <li className="flex items-center justify-between">
            <span className="text-muted-foreground">Takes about</span>
            <span className="font-semibold">2 minutes</span>
          </li>
        </ul>
        <Button asChild variant="cta" size="lg" className="w-full shadow-glow">
          <a href={href}>
            Apply now <ArrowRight aria-hidden="true" />
          </a>
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">Your profile and resume go straight to {schoolName}. No agents, no fees.</p>
      </div>
    </div>
  );
}

export function JobSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="space-y-6 pb-16 pt-10">
          <Skeleton className="h-4 w-20 bg-white/10" />
          <div className="flex items-end gap-6">
            <Skeleton className="size-24 rounded-[24px] bg-white/10" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-3 w-28 bg-white/10" />
              <Skeleton className="h-14 w-2/3 bg-white/10" />
              <Skeleton className="h-5 w-1/3 bg-white/10" />
            </div>
          </div>
          <Skeleton className="h-10 w-3/4 rounded-full bg-white/10" />
        </PageWrap>
      </Band>
      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-14 py-14 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-4/5" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
        <Skeleton className="h-[420px] rounded-[28px] max-lg:hidden" />
      </PageWrap>
    </>
  );
}
