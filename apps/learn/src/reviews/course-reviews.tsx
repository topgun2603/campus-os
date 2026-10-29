'use client';

/**
 * A course page's reviews (S4-PUB-20): the average and a bar per star - tap a
 * bar to read only those - "with words", a sort, and the reviews themselves
 * with the teacher's reply under any they answered. A feed on the data-table
 * kit (S4-PUB-19): paged by the server, grown by "Show more", the filters in
 * the URL under "r." so they do not meet anything else on the page.
 */
import { MessageSquareQuote } from 'lucide-react';
import type { Locale } from '../i18n.ts';
import { DataList } from '../data/data-list.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { ListControls } from '../data/use-list.ts';
import { cn } from '../lib/cn.ts';
import { monogram } from '../market.ts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { PublicReview, PublicReviewPage } from './model.ts';
import { RatingBars, Stars } from './stars.tsx';
import { reviewStrings, type ReviewStrings } from './strings.ts';

export const COURSE_REVIEWS_SPEC: ListSpec = {
  prefix: 'r.',
  pageSizes: [10],
  defaultPageSize: 10,
  defaultSort: { id: 'createdAt', desc: true },
  sorts: { createdAt: { asc: 'oldest', desc: 'newest' }, stars: { asc: 'lowest', desc: 'highest' } },
  filters: ['stars', 'withWords'],
  single: ['withWords'],
};

const SORTS = {
  newest: { id: 'createdAt', desc: true },
  highest: { id: 'stars', desc: true },
  lowest: { id: 'stars', desc: false },
} as const;
type SortKey = keyof typeof SORTS;

const dateOf = (iso: string, locale: Locale): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale === 'en' ? 'en-IN' : `${locale}-IN`, { day: 'numeric', month: 'long', year: 'numeric' });
};

function chip(on: boolean): string {
  return cn(
    'inline-flex h-9 items-center gap-1.5 rounded-button border px-3.5 text-sm font-semibold transition-colors',
    on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:border-primary/40 hover:bg-accent',
  );
}

function Head({ s, c, first }: { s: ReviewStrings; c: ListControls; first: PublicReviewPage | undefined }) {
  const stars = (c.state.filters['stars'] ?? []).map(Number);
  const words = c.state.filters['withWords']?.[0] === 'true';
  const sortKey: SortKey = c.state.sort?.id === 'stars' ? (c.state.sort.desc ? 'highest' : 'lowest') : 'newest';
  const summary = first?.summary;
  if (!summary) {
    return (
      <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)]" aria-hidden="true">
        <div className="grid gap-2">
          <Skeleton className="h-12 w-20" />
          <Skeleton className="h-5 w-28" />
        </div>
        <div className="grid gap-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-3" width={`${90 - i * 12}%`} />
          ))}
        </div>
      </div>
    );
  }
  if (summary.count === 0) return null;
  return (
    <div className="grid gap-5">
      <RatingBars
        average={summary.average}
        count={summary.count}
        byStars={summary.byStars}
        countLabel={s.ratingCount(summary.count)}
        picked={stars}
        onPick={(n) => c.setFilter('stars', stars.includes(n) ? stars.filter((x) => x !== n).map(String) : [...stars, n].map(String))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <div className="flex flex-wrap gap-2" role="group" aria-label={s.reviewsTitle}>
          <button type="button" className={chip(!stars.length && !words)} aria-pressed={!stars.length && !words} onClick={() => c.clear()}>
            {s.all}
          </button>
          <button
            type="button"
            className={chip(words)}
            aria-pressed={words}
            onClick={() => c.setFilter('withWords', words ? [] : ['true'])}
            data-filter="words"
          >
            <MessageSquareQuote className="size-4" aria-hidden="true" />
            {s.withWords}
          </button>
        </div>
        <Select value={sortKey} onValueChange={(v) => c.setSort(SORTS[v as SortKey])}>
          <SelectTrigger aria-label={s.sortLabel} className="h-9 min-w-[10.5rem]" data-part="review-sort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="newest">{s.sortNewest}</SelectItem>
            <SelectItem value="highest">{s.sortHighest}</SelectItem>
            <SelectItem value="lowest">{s.sortLowest}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

export function ReviewItem({ r, s, locale }: { r: PublicReview; s: ReviewStrings; locale: Locale }) {
  return (
    <article className="grid gap-3 rounded-card border bg-card p-5 shadow-soft" data-review={r.id}>
      <header className="flex items-start gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-full bg-secondary text-sm font-extrabold text-secondary-foreground" aria-hidden="true">
          {monogram(r.reviewerName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{r.reviewerName}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Stars value={r.stars} size="xs" label={s.starsOf(r.stars)} />
            <span>{dateOf(r.createdAt, locale)}</span>
            {r.editedAt ? <span>· {s.edited}</span> : null}
          </p>
        </div>
      </header>
      {r.body ? <p className="whitespace-pre-line text-pretty text-[15px] leading-relaxed text-foreground/90">{r.body}</p> : null}
      {r.reply ? (
        <div className="ml-2 grid gap-1 border-l-[3px] border-primary/40 bg-muted/50 py-2.5 pl-4 pr-3 sm:ml-12">
          <p className="text-sm font-bold">{s.replyFrom(r.reply.sellerName)}</p>
          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85">{r.reply.body}</p>
        </div>
      ) : null}
    </article>
  );
}

export function CourseReviews({ slug, locale }: { slug: string; locale: Locale }) {
  const s = reviewStrings(locale);
  return (
    <DataList<PublicReview, PublicReviewPage>
      id={`course-reviews-${slug}`}
      url={`/api/market/courses/${slug}/reviews`}
      spec={COURSE_REVIEWS_SPEC}
      label={s.reviewsTitle}
      itemKey={(r) => r.id}
      item={(r) => <ReviewItem r={r} s={s} locale={locale} />}
      head={(c, first) => <Head s={s} c={c} first={first} />}
      empty={{ title: s.emptyTitle, body: s.emptyBody }}
      t={{ more: s.more, shownOf: s.shownOf, filteredTitle: s.filteredTitle, filteredBody: s.filteredBody, reset: s.showAll }}
    />
  );
}
