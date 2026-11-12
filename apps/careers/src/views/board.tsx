/**
 * The job board: the band with the search, the filters beside the results
 * (a Sheet on phones), and every state - results, no match, nothing posted,
 * the API down or refusing. Skeletons mirror the same grid.
 */
import { ArrowRight, Search } from 'lucide-react';
import { Fragment } from 'react';
import { isFiltered, jobsHref } from '../careers-api.ts';
import { promoAfter } from '../learn-promo.ts';
import { ROLE_LABEL } from '../labels.ts';
import type { BoardData } from '../load.ts';
import { jobListJsonLd, jsonLdText } from '../seo.ts';
import { Button } from '../ui/button.tsx';
import { LearnFeature, LearnNote } from '../ui/learn-promo.tsx';
import { StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { Band, JobCard, JobCardSkeleton, PageWrap, StateView, stateForReason } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { ActiveFilters, FilterPanel, FilterSheet, SortSelect } from './filters.tsx';

export function boardTitle(data: BoardData): string {
  const q = data.query;
  const what = q.role ? ROLE_LABEL[q.role].split(' · ')[0] : q.subject ? `${q.subject} teacher` : q.q ? `“${q.q}”` : 'School';
  return `${what} jobs${q.city ? ` in ${q.city}` : ' across India'}`;
}

function BoardBand({ data, total }: { data: BoardData; total: number | null }) {
  const q = data.query;
  return (
    <Band className="-mt-16 pt-16">
      <PageWrap className="relative py-10 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">{total === null ? 'The job board' : `${total.toLocaleString('en-IN')} ${total === 1 ? 'opening' : 'openings'}`}</p>
        <h1 className="display mt-3 text-[36px] font-medium leading-[1.02] text-white sm:text-[56px]">{boardTitle(data)}</h1>
        <form action="/jobs" method="get" role="search" className="mt-7 flex max-w-2xl gap-2 rounded-[24px] border border-white/15 bg-white/[0.07] p-1.5 backdrop-blur-xl">
          {q.city ? <input type="hidden" name="city" value={q.city} /> : null}
          {q.role ? <input type="hidden" name="role" value={q.role} /> : null}
          {q.board ? <input type="hidden" name="board" value={q.board} /> : null}
          <label className="flex h-12 flex-1 items-center gap-3 rounded-[20px] bg-white px-4 text-foreground">
            <Search className="size-5 flex-none text-primary" aria-hidden="true" />
            <span className="sr-only">Search jobs</span>
            <input name="q" type="search" defaultValue={q.q} placeholder="Role, subject or school" maxLength={100} enterKeyHint="search" className="h-full min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none placeholder:text-muted-foreground" />
          </label>
          <Button type="submit" variant="cta" className="h-12 rounded-[20px] px-6 max-sm:px-4">
            <span className="max-sm:sr-only">Search</span>
            <ArrowRight className="sm:hidden" aria-hidden="true" />
          </Button>
        </form>
      </PageWrap>
    </Band>
  );
}

export function BoardView({ data }: { data: BoardData }) {
  const { results, query, now } = data;
  if (results.kind !== 'ok') {
    return (
      <>
        <BoardBand data={data} total={null} />
        <PageWrap>
          <StateView
            kind={results.kind === 'error' ? stateForReason(results.reason) : results.kind === 'noPermission' ? 'noPermission' : 'error'}
            {...(results.kind === 'noPermission' ? { title: 'The board is closed to you right now', body: 'Your access has been paused. Sign in again, or write to support if this keeps happening.', action: { href: '/sign-in?next=/jobs', label: 'Sign in' } } : { action: { href: jobsHref(query), label: 'Try again' } })}
          />
        </PageWrap>
      </>
    );
  }
  const page = results.data;
  const filtered = isFiltered(query);
  return (
    <>
      {page.items.length > 0 ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jobListJsonLd(page.items)) }} /> : null}
      <BoardBand data={data} total={page.total} />
      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-8 py-8 sm:py-12 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-12">
        <aside className="max-lg:hidden" aria-label="Filters">
          {/* The card keeps its rounded shape; only its contents scroll, with no bar
              in the corner, and a fade at the foot says there is more below. */}
          <div className="sticky top-24 flex max-h-[calc(100dvh-7rem)] flex-col overflow-hidden rounded-card border bg-card shadow-soft after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-10 after:bg-gradient-to-t after:from-card after:to-transparent">
            <div className="overflow-y-auto overscroll-contain p-5 pb-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterPanel query={query} facets={page.facets} />
            </div>
          </div>
        </aside>
        <div className="min-w-0">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <FilterSheet query={query} facets={page.facets} total={page.total} />
            <p className="text-sm font-semibold text-muted-foreground" aria-live="polite">
              {page.total === 0 ? 'No openings' : `Showing ${page.items.length} of ${page.total}`}
            </p>
            <div className="ml-auto">
              <SortSelect query={query} />
            </div>
          </div>
          <div className="mb-6">
            <ActiveFilters query={query} />
          </div>
          {page.items.length === 0 ? (
            <>
              <div className="rounded-card border border-dashed bg-card">
                <StateView kind={filtered ? 'noResults' : 'empty'} compact {...(filtered ? { action: { href: '/jobs', label: 'Clear all filters' } } : {})} />
              </div>
              <LearnNote
                from="board-empty"
                title="While you wait for the right opening"
                body="Teach from home on Campus Learn: record your lessons once and sell them to learners across India. Free to start."
                className="mt-5"
              />
            </>
          ) : (
            <>
              <StaggerGrid className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-2">
                {page.items.map((job, i) => (
                  <Fragment key={job.id}>
                    <StaggerItem>
                      <JobCard job={job} now={now} />
                    </StaggerItem>
                    {/* One Learn promotion per page, after the first few openings (or the last, on a short page). */}
                    {i === promoAfter(page.items.length) ? (
                      <StaggerItem className="xl:col-span-2">
                        <LearnFeature from="board" />
                      </StaggerItem>
                    ) : null}
                  </Fragment>
                ))}
              </StaggerGrid>
              {page.nextCursor ? (
                <div className="mt-10 flex justify-center">
                  <Button asChild variant="outline" size="lg">
                    <a href={jobsHref(query, { cursor: page.nextCursor })}>
                      Show more openings <ArrowRight aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              ) : (
                <p className="mt-10 text-center text-sm text-muted-foreground">That is every opening{filtered ? ' that matches' : ''}. New ones arrive most mornings.</p>
              )}
            </>
          )}
        </div>
      </PageWrap>
    </>
  );
}

export function BoardSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="space-y-4 py-10 sm:py-14">
          <Skeleton className="h-3 w-32 bg-white/10" />
          <Skeleton className="h-14 w-2/3 bg-white/10" />
          <Skeleton className="h-[60px] max-w-2xl rounded-[24px] bg-white/10" />
        </PageWrap>
      </Band>
      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-8 py-8 sm:py-12 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-12">
        <Skeleton className="h-[640px] rounded-card max-lg:hidden" />
        <div>
          <div className="mb-11 flex justify-between">
            <Skeleton className="h-11 w-40 rounded-full" />
            <Skeleton className="h-11 w-44 rounded-full" />
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <JobCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </PageWrap>
    </>
  );
}
