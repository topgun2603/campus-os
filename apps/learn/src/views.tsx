/**
 * The four pages, as functions of what the API returned.
 *
 * The route files under app/ fetch and pass the results in; everything a
 * visitor sees is decided here, so the tests can render each screen state from
 * a plain object without a Next runtime or a network.
 *
 * Built from shadcn/ui primitives and Tailwind on the learn brand (ADR-0023).
 */
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Globe,
  GraduationCap,
  Languages,
  MonitorSmartphone,
  Play,
  PlayCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Locale, Strings } from './i18n.ts';
import { languageName } from './i18n.ts';
import { cn } from './lib/cn.ts';
import type { FeedShort, Loaded, MarketCategory, MarketCategoryList, MarketCourse, MarketCoursePage, MarketCreator, SearchQuery } from './market.ts';
import { EMPTY_QUERY, isFiltered, LANGUAGES, monogram, rupees, searchHref } from './market.ts';
import { CourseReviews } from './reviews/course-reviews.tsx';
import { Stars } from './reviews/stars.tsx';
import { reviewStrings } from './reviews/strings.ts';
import { breadcrumbJsonLd, courseJsonLd, courseListJsonLd, creatorJsonLd, websiteJsonLd } from './seo.ts';
import { Badge } from './ui/badge.tsx';
import { Button } from './ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card.tsx';
import { Input } from './ui/input.tsx';
import { PressLink, Reveal } from './ui/motion.tsx';
import type { StateKind } from './ui/parts.tsx';
import { CardSkeletons, CategoryChips, Cover, CourseGrid, JsonLd, Loading, PageWrap, Price, SectionHead, StateView } from './ui/parts.tsx';
import { Sheet } from './ui/sheet.tsx';
import { Skeleton } from './ui/skeleton.tsx';
import { SortSelect } from './ui/sort.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs.tsx';

/** The state a failed read draws. */
export function failureKind(result: Exclude<Loaded<unknown>, { kind: 'ok' }>): StateKind {
  if (result.kind === 'notFound') return 'notFound';
  if (result.kind === 'noPermission') return 'noPermission';
  return result.reason === 'busy' ? 'busy' : 'error';
}

/**
 * A green band, edge to edge. `ring` turns the focus ring sunflower inside it,
 * because a green ring on a green band is no ring at all.
 */
const band = 'relative isolate overflow-hidden bg-linear-to-br from-hero-from to-hero-to text-on-hero [--ring:var(--cta)]';

function BandGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -right-32 -top-40 size-[34rem] rounded-full bg-cta/10 blur-3xl" />
      <div className="absolute -bottom-48 -left-24 size-[30rem] rounded-full bg-white/[0.06]" />
      <svg className="absolute inset-0 size-full opacity-[0.07]" aria-hidden="true">
        <defs>
          <pattern id="band-dots" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.4" fill="white" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#band-dots)" />
      </svg>
    </div>
  );
}

function Crumbs({ trail, onBand = false }: { trail: { name: string; path?: string }[]; onBand?: boolean }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={cn('flex flex-wrap items-center gap-1.5 text-sm font-medium', onBand ? 'text-white/75' : 'text-muted-foreground')}>
        {trail.map((s, i) => (
          <li key={`${s.name}-${i}`} className="flex items-center gap-1.5">
            {i > 0 ? <ChevronRight className="size-3.5 opacity-70" aria-hidden="true" /> : null}
            {s.path ? (
              <a href={s.path} className={cn('rounded-md transition-colors', onBand ? 'hover:text-white' : 'hover:text-foreground')}>
                {s.name}
              </a>
            ) : (
              <span aria-current="page" className={onBand ? 'text-white' : 'text-foreground'}>
                {s.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// -------------------------------------------------------------------- home

export interface HomeData {
  categories: Loaded<MarketCategoryList>;
  newest: Loaded<MarketCoursePage>;
  /** Up to two of the biggest categories, each with its courses. */
  shelves: { category: MarketCategory; courses: MarketCourse[] }[];
  /** The newest shorts for the home page's rail (S4-PUB-11). Optional: a page drawn without them is still a page. */
  shorts?: FeedShort[];
}

function Hero({ t, children }: { t: Strings; children?: ReactNode }) {
  return (
    <section className={band}>
      <BandGlow />
      <div className="page-wrap grid items-center gap-12 pb-16 pt-12 sm:pb-20 sm:pt-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16 lg:pb-24 lg:pt-20">
        <Reveal className="min-w-0">
          <Badge variant="onHero" className="mb-6 px-3 py-1 text-[13px]">
            <Sparkles aria-hidden="true" /> {t.tagline}
          </Badge>
          <h1 className="text-balance text-[34px] font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-[58px]">{t.heroTitle}</h1>
          <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed text-white/85 sm:text-lg">{t.heroBody}</p>
          <form
            action="/search"
            method="get"
            role="search"
            className="mt-8 flex max-w-xl items-center gap-1 rounded-button bg-card p-1.5 pl-4 shadow-card ring-cta/70 transition-shadow focus-within:ring-[3px]"
          >
            <label htmlFor="hero-q" className="sr-only">
              {t.searchHint}
            </label>
            <Search className="size-5 flex-none text-muted-foreground" aria-hidden="true" />
            <Input
              id="hero-q"
              name="q"
              type="search"
              placeholder={t.searchHint}
              autoComplete="off"
              enterKeyHint="search"
              maxLength={100}
              className="h-11 border-0 bg-transparent px-2 focus-visible:ring-0"
            />
            <Button type="submit" variant="cta" size="lg" className="h-11 px-5 sm:px-7">
              {t.searchButton}
            </Button>
          </form>
          {children}
        </Reveal>
        <HeroArt />
      </div>
    </section>
  );
}

/**
 * The owner's illustration (docs/design/illustrations, S4-WEB-37) on a white
 * card lifted off the green band, with a small "continue" chip in the
 * brand's yellow - the same picture the app's onboarding opens on.
 * Decorative: the heading beside it says what the page is.
 */
function HeroArt() {
  return (
    <Reveal delay={0.12} className="relative mx-auto w-full max-w-[340px] sm:max-w-[420px] lg:max-w-[500px]">
      <div aria-hidden="true" className="relative">
        <div className="overflow-hidden rounded-[32px] bg-white p-4 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.45)]">
          <img
            src="/illustrations/01_student_learning.png"
            alt=""
            width={512}
            height={512}
            className="aspect-square w-full object-contain"
          />
        </div>
        <div className="absolute -bottom-5 -left-4 flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-card sm:-left-8">
          <span className="flex size-10 items-center justify-center rounded-full bg-cta text-cta-foreground">
            <PlayCircle className="size-6" />
          </span>
          <span className="space-y-1.5">
            <span className="block h-2.5 w-28 rounded-full bg-muted" />
            <span className="block h-2 w-20 overflow-hidden rounded-full bg-muted">
              <span className="block h-full w-[64%] rounded-full bg-primary" />
            </span>
          </span>
        </div>
      </div>
    </Reveal>
  );
}

function ValueStrip({ t }: { t: Strings }) {
  const points: [LucideIcon, string][] = [
    [ShieldCheck, t.pointReviewed],
    [Languages, t.pointLanguages],
    [MonitorSmartphone, t.pointDevices],
  ];
  return (
    <div className="border-b bg-muted">
      <ul className="page-wrap grid gap-4 py-6 sm:grid-cols-3 sm:gap-6">
        {points.map(([Glyph, text]) => (
          <li key={text} className="flex items-center gap-3 text-sm font-semibold">
            <span className="flex size-10 flex-none items-center justify-center rounded-2xl bg-secondary text-secondary-foreground">
              <Glyph className="size-5" aria-hidden="true" />
            </span>
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CategoryTiles({ categories, t }: { categories: MarketCategory[]; t: Strings }) {
  return (
    <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
      {categories.map((c, i) => (
        <li key={c.slug}>
          <PressLink
            href={searchHref({ ...EMPTY_QUERY, category: c.slug })}
            className="group flex h-full items-center gap-4 rounded-card border bg-card p-4 shadow-soft transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card sm:p-5"
          >
            <span className={cn('flex size-12 flex-none items-center justify-center rounded-2xl text-base font-extrabold text-white', `cover-${i % 6}`)} aria-hidden="true">
              {monogram(c.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold leading-tight">{c.name}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">{t.courseCount(c.courseCount)}</span>
            </span>
            <ArrowRight className="size-5 flex-none text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
          </PressLink>
        </li>
      ))}
    </ul>
  );
}

export function HomeView({ data, t }: { data: HomeData; t: Strings }) {
  const cats = data.categories.kind === 'ok' ? data.categories.data.items.filter((c) => c.courseCount > 0) : [];
  const shelves = [
    { key: 'newest', label: t.newest, courses: data.newest.kind === 'ok' ? data.newest.data.items : [], href: searchHref({ ...EMPTY_QUERY, sort: 'newest' }) },
    ...data.shelves.map((s) => ({ key: s.category.slug, label: s.category.name, courses: s.courses, href: searchHref({ ...EMPTY_QUERY, category: s.category.slug }) })),
  ];
  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      <Hero t={t}>
        {cats.length > 0 ? (
          <div className="mt-7 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-semibold text-white/75">{t.popular}:</span>
            <CategoryChips tone="hero" categories={cats.slice(0, 3)} hrefFor={(slug) => searchHref({ ...EMPTY_QUERY, category: slug })} />
          </div>
        ) : null}
      </Hero>
      <ValueStrip t={t} />
      {data.shorts && data.shorts.length > 0 ? <ShortsRail shorts={data.shorts} t={t} /> : null}
      <PageWrap>
        {data.newest.kind !== 'ok' ? (
          <StateView kind={failureKind(data.newest)} t={t} action={{ href: '/', label: t.retry }} />
        ) : data.newest.data.items.length === 0 ? (
          <StateView kind="empty" t={t} />
        ) : (
          <>
            <section className="pt-14 sm:pt-20" aria-labelledby="shelf-h">
              <SectionHead id="shelf-h" title={t.shelfTitle} description={t.shelfBody} />
              <Tabs defaultValue="newest">
                <TabsList aria-label={t.shelfTitle}>
                  {shelves.map((s) => (
                    <TabsTrigger key={s.key} value={s.key}>
                      {s.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {shelves.map((s) => (
                  <TabsContent key={s.key} value={s.key}>
                    <CourseGrid courses={s.courses} t={t} layout="shelf" />
                    <div className="mt-8 flex justify-center">
                      <Button asChild variant="outline">
                        <a href={s.href}>
                          {t.seeAll}: {s.label} <ArrowRight aria-hidden="true" />
                        </a>
                      </Button>
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
              <JsonLd data={courseListJsonLd(data.newest.data.items)} />
            </section>
            {cats.length > 0 ? (
              <section className="pb-6 pt-16 sm:pt-20" aria-labelledby="cat-h">
                <SectionHead id="cat-h" title={t.categoriesTitle} description={t.categoriesBody} href="/search" linkLabel={t.allCourses} />
                <CategoryTiles categories={cats} t={t} />
              </section>
            ) : null}
          </>
        )}
      </PageWrap>
    </>
  );
}

/** A row of vertical thumbnails, each opening the feed on that short (S4-PUB-11). */
export function ShortsRail({ shorts, t }: { shorts: FeedShort[]; t: Strings }) {
  return (
    <PageWrap>
      <section className="pt-14 sm:pt-20" aria-labelledby="shorts-h" data-section="shorts-rail">
        <SectionHead id="shorts-h" title={t.shortsRailTitle} description={t.shortsRailBody} href="/shorts" linkLabel={t.shortsSeeAll} />
        <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {shorts.map((s) => (
            <li key={s.id} className="w-[150px] flex-none snap-start sm:w-[180px]">
              <a href={`/shorts?start=${s.id}`} className="group block" data-short={s.id}>
                <span className="relative block aspect-[9/16] overflow-hidden rounded-[22px] bg-ink shadow-soft">
                  <img
                    src={`/shorts/${s.id}/thumbnail?v=${encodeURIComponent(s.thumbnailVersion)}`}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3 pt-10">
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-white">{s.caption}</span>
                    <span className="mt-1 block truncate text-xs text-white/75">{s.seller.name}</span>
                  </span>
                  <span className="absolute left-2.5 top-2.5 flex size-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
                    <Play className="size-4" aria-hidden="true" />
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </PageWrap>
  );
}

export function HomeSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <Hero t={t} />
      <ValueStrip t={t} />
      <PageWrap>
        <section className="pt-14 sm:pt-20">
          <div className="mb-6 sm:mb-8">
            <Skeleton className="h-8" width={320} />
            <Skeleton className="mt-3 h-4" width={260} />
          </div>
          <div className="mb-6 flex gap-2">
            {[96, 132, 120].map((w) => (
              <Skeleton key={w} className="h-10 rounded-button" width={w} />
            ))}
          </div>
          <CardSkeletons count={8} layout="shelf" />
        </section>
      </PageWrap>
    </Loading>
  );
}

// ------------------------------------------------------------------ search

export interface SearchData {
  query: SearchQuery;
  categories: Loaded<MarketCategoryList>;
  results: Loaded<MarketCoursePage>;
}

function priceOptions(t: Strings): [NonNullable<SearchQuery['price']>, string][] {
  return [
    ['free', t.priceFree],
    ['under500', t.priceUnder500],
    ['500to2000', t.price500to2000],
    ['over2000', t.priceOver2000],
  ];
}

interface FacetOption {
  label: string;
  href: string;
  active: boolean;
  count?: number;
}

/**
 * One filter group. Each choice is a link to its own result page, so filters
 * work before JavaScript, a filtered page can be shared, and choosing one
 * needs no Apply button.
 */
function FacetGroup({ title, options }: { title: string; options: FacetOption[] }) {
  return (
    <div className="border-b py-5 first:pt-0 last:border-0 last:pb-0">
      <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wider text-muted-foreground">{title}</h3>
      <ul className="flex flex-col gap-0.5">
        {options.map((o) => (
          <li key={o.href + o.label}>
            <a
              href={o.href}
              aria-current={o.active ? 'true' : undefined}
              className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-2 text-[15px] font-medium text-foreground/85 transition-colors hover:bg-accent hover:text-accent-foreground aria-[current=true]:font-semibold aria-[current=true]:text-foreground"
            >
              <span className="flex size-[18px] flex-none items-center justify-center rounded-full border-2 border-input bg-card transition-colors group-hover:border-primary/60 group-aria-[current=true]:border-primary">
                <span className="size-2 rounded-full bg-primary opacity-0 group-aria-[current=true]:opacity-100" />
              </span>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.count === undefined ? null : <span className="text-xs tabular-nums text-muted-foreground">{o.count}</span>}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Facets({ query, categories, t }: { query: SearchQuery; categories: MarketCategory[]; t: Strings }) {
  return (
    <div>
      {categories.length > 0 ? (
        <FacetGroup
          title={t.categories}
          options={[
            { label: t.anyOption, href: searchHref(query, { category: null }), active: !query.category },
            ...categories.map((c) => ({ label: c.name, href: searchHref(query, { category: c.slug }), active: query.category === c.slug, count: c.courseCount })),
          ]}
        />
      ) : null}
      <FacetGroup
        title={t.priceFacet}
        options={[
          { label: t.anyOption, href: searchHref(query, { price: null }), active: !query.price },
          ...priceOptions(t).map(([v, l]) => ({ label: l, href: searchHref(query, { price: v }), active: query.price === v })),
        ]}
      />
      <FacetGroup
        title={t.languageFacet}
        options={[
          { label: t.anyOption, href: searchHref(query, { language: null }), active: !query.language },
          ...LANGUAGES.map((l) => ({ label: languageName(l), href: searchHref(query, { language: l }), active: query.language === l })),
        ]}
      />
    </div>
  );
}

/** What is narrowing the results, each removable on its own. */
function ActiveFilters({ query, categories, t }: { query: SearchQuery; categories: MarketCategory[]; t: Strings }) {
  const chips: { label: string; href: string }[] = [];
  if (query.category) chips.push({ label: categories.find((c) => c.slug === query.category)?.name ?? query.category, href: searchHref(query, { category: null }) });
  if (query.price) chips.push({ label: priceOptions(t).find(([v]) => v === query.price)?.[1] ?? query.price, href: searchHref(query, { price: null }) });
  if (query.language) chips.push({ label: languageName(query.language), href: searchHref(query, { language: null }) });
  if (chips.length === 0) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <span className="sr-only">{t.activeFilters}</span>
      {chips.map((c) => (
        <Badge key={c.href} asChild variant="secondary" className="h-8 gap-1 py-0 pl-3 pr-1.5 text-[13px] hover:bg-accent">
          <a href={c.href} aria-label={t.removeFilter(c.label)}>
            {c.label}
            <span className="flex size-5 items-center justify-center rounded-full bg-card/70">
              <X className="size-3" aria-hidden="true" />
            </span>
          </a>
        </Badge>
      ))}
      <a href={searchHref({ ...EMPTY_QUERY, q: query.q })} className="ml-1 text-sm font-semibold text-primary underline-offset-4 hover:underline">
        {t.clearAll}
      </a>
    </div>
  );
}

function activeCount(q: SearchQuery): number {
  return [q.category, q.price, q.language].filter(Boolean).length;
}

function SearchShell({ query, categories, t, title, count, toolbar, children }: {
  query: SearchQuery;
  categories: MarketCategory[];
  t: Strings;
  title: ReactNode;
  count: ReactNode;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageWrap className="pb-8 pt-8 sm:pt-10">
      <Crumbs trail={[{ name: t.home, path: '/' }, { name: t.allCourses }]} />
      <div className="mt-4 flex flex-col gap-1">
        {title}
        {count}
      </div>
      {categories.length > 0 ? (
        <div className="mt-6">
          <CategoryChips
            categories={categories}
            current={query.category}
            hrefFor={(slug) => searchHref(query, { category: slug })}
            allLabel={t.allCourses}
            allHref={searchHref(query, { category: null })}
          />
        </div>
      ) : null}
      <div className="mt-8 grid gap-8 border-t pt-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-12">
        <aside className="hidden lg:block" aria-label={t.filters}>
          <div className="sticky top-24">
            <p className="mb-5 flex items-center gap-2 text-base font-bold">
              <SlidersHorizontal className="size-[18px]" aria-hidden="true" /> {t.filters}
            </p>
            <Facets query={query} categories={categories} t={t} />
          </div>
        </aside>
        <div className="min-w-0">
          {toolbar}
          <ActiveFilters query={query} categories={categories} t={t} />
          {children}
        </div>
      </div>
    </PageWrap>
  );
}

function SearchToolbar({ query, categories, t }: { query: SearchQuery; categories: MarketCategory[]; t: Strings }) {
  const sorts: [NonNullable<SearchQuery['sort']>, string][] = [
    ...(query.q ? ([['relevance', t.sortRelevance]] as [NonNullable<SearchQuery['sort']>, string][]) : []),
    ['newest', t.sortNewest],
    ['price_asc', t.sortPriceAsc],
    ['price_desc', t.sortPriceDesc],
  ];
  const n = activeCount(query);
  return (
    <div className="mb-5 flex items-center justify-between gap-3 lg:justify-end">
      <div className="lg:hidden">
        <Sheet
          title={t.filterResults}
          closeLabel={t.close}
          trigger={
            <Button variant="outline">
              <SlidersHorizontal aria-hidden="true" /> {t.filters}
              {n > 0 ? <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{n}</span> : null}
            </Button>
          }
        >
          <Facets query={query} categories={categories} t={t} />
        </Sheet>
      </div>
      <SortSelect
        label={t.sortBy}
        value={query.sort ?? (query.q ? 'relevance' : 'newest')}
        options={sorts.map(([v, l]) => ({ value: v, label: l, href: searchHref(query, { sort: v }) }))}
      />
    </div>
  );
}

export function SearchView({ data, t }: { data: SearchData; t: Strings }) {
  const { query, results } = data;
  const categories = data.categories.kind === 'ok' ? data.categories.data.items.filter((c) => c.courseCount > 0) : [];
  const title = query.q ? t.resultsFor(query.q) : (categories.find((c) => c.slug === query.category)?.name ?? t.allCourses);
  const ok = results.kind === 'ok' && results.data.items.length > 0;
  let body: ReactNode;
  if (results.kind !== 'ok') {
    body = <StateView kind={failureKind(results)} t={t} action={{ href: searchHref(query), label: t.retry }} />;
  } else if (results.data.items.length === 0) {
    body = isFiltered(query) ? (
      <StateView kind="noMatch" t={t} action={{ href: '/search', label: t.clearFilters }} />
    ) : (
      <StateView kind="empty" t={t} />
    );
  } else {
    body = (
      <>
        <CourseGrid courses={results.data.items} t={t} layout="withSidebar" />
        {results.data.nextCursor ? (
          <div className="mt-10 flex justify-center">
            <Button asChild variant="outline" size="lg">
              <a href={searchHref(query, { cursor: results.data.nextCursor })} rel="next">
                {t.showMore}
              </a>
            </Button>
          </div>
        ) : null}
      </>
    );
  }
  return (
    <SearchShell
      query={query}
      categories={categories}
      t={t}
      title={<h1 className="text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>}
      count={ok && results.kind === 'ok' ? <p className="text-muted-foreground">{t.results(results.data.items.length, Boolean(results.data.nextCursor))}</p> : null}
      toolbar={<SearchToolbar query={query} categories={categories} t={t} />}
    >
      {body}
    </SearchShell>
  );
}

export function SearchSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <PageWrap className="pb-8 pt-8 sm:pt-10">
        <Skeleton className="h-4" width={140} />
        <div className="mt-4 flex flex-col gap-2">
          <Skeleton className="h-9" width={280} />
          <Skeleton className="h-5" width={90} />
        </div>
        <div className="mt-6 flex gap-2 overflow-hidden">
          {[110, 150, 130, 160].map((w) => (
            <Skeleton key={w} className="h-9 flex-none rounded-button" width={w} />
          ))}
        </div>
        <div className="mt-8 grid gap-8 border-t pt-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-12">
          <aside className="hidden lg:block">
            <Skeleton className="mb-5 h-5" width={90} />
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} className="mb-3.5 h-5" width={i % 3 === 0 ? 120 : 180} />
            ))}
          </aside>
          <div className="min-w-0">
            <div className="mb-5 flex items-center justify-between lg:justify-end">
              <Skeleton className="h-11 rounded-button lg:hidden" width={110} />
              <Skeleton className="h-10 rounded-button" width={200} />
            </div>
            <CardSkeletons count={6} layout="withSidebar" />
          </div>
        </div>
      </PageWrap>
    </Loading>
  );
}

// ------------------------------------------------------------------ course

export interface CourseData {
  course: Loaded<MarketCourse>;
  /** The seller's other courses; a failure here just hides the row. */
  more: MarketCourse[];
  categoryName: string | null;
}

/**
 * The course page's frame. The hero is a band edge to edge; the price card is
 * the right-hand column, spanning both rows, so on a wide screen it rides over
 * the band and then sticks while the description scrolls past.
 */
const courseGrid = 'page-wrap grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]';
const courseBand =
  'relative isolate py-10 text-on-hero [--ring:var(--cta)] sm:py-12 lg:col-start-1 lg:row-start-1 lg:py-16 before:absolute before:inset-y-0 before:-inset-x-[100vmax] before:-z-10 before:bg-linear-to-b before:from-hero-from before:to-deep';

export function CourseView({ data, t, locale = 'en' }: { data: CourseData; t: Strings; locale?: Locale }) {
  if (data.course.kind !== 'ok') {
    const kind = failureKind(data.course);
    return (
      <PageWrap>
        <StateView kind={kind} t={t} action={kind === 'error' || kind === 'busy' ? { href: '', label: t.retry } : { href: '/search', label: t.browse }} />
      </PageWrap>
    );
  }
  const c = data.course.data;
  const gstPercent = `${(c.gstRateBp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
  const trail = [
    { name: t.home, path: '/' },
    ...(c.categorySlug && data.categoryName ? [{ name: data.categoryName, path: `/search?category=${c.categorySlug}` }] : []),
    { name: c.title, path: `/courses/${c.slug}` },
  ];
  const facts: [LucideIcon, string][] = [
    [PlayCircle, t.lessons(c.lessonCount)],
    [Globe, languageName(c.language)],
    ...(c.classLabel ? ([[GraduationCap, c.classLabel]] as [LucideIcon, string][]) : []),
    ...(c.subjectLabel ? ([[BookOpen, c.subjectLabel]] as [LucideIcon, string][]) : []),
  ];
  const includes: [LucideIcon, string][] = [
    [PlayCircle, t.insideLessons(c.lessonCount)],
    [Globe, t.insideLanguage(languageName(c.language))],
    [MonitorSmartphone, t.insideDevices],
  ];
  return (
    <>
      <JsonLd data={[courseJsonLd(c), breadcrumbJsonLd(trail)]} />
      <div className={courseGrid}>
        <section className={courseBand}>
          <BandGlow />
          <Crumbs trail={trail.slice(0, -1)} onBand />
          <Reveal>
            {data.categoryName || c.classLabel ? (
              <div className="mt-6 flex flex-wrap gap-2">
                {data.categoryName ? <Badge variant="cta">{data.categoryName}</Badge> : null}
                {c.classLabel ? <Badge variant="onHero">{c.classLabel}</Badge> : null}
              </div>
            ) : null}
            <h1 className="mt-4 text-balance text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-[44px]">{c.title}</h1>
            {c.summary ? <p className="mt-4 max-w-2xl text-pretty text-base leading-relaxed text-white/85 sm:text-lg">{c.summary}</p> : null}
            <div className="mt-6 flex items-center gap-3">
              <span className="flex size-10 flex-none items-center justify-center rounded-full bg-cta text-sm font-extrabold text-cta-foreground" aria-hidden="true">
                {monogram(c.seller.name)}
              </span>
              <p className="text-sm text-white/80">
                {t.by}{' '}
                <a href={`/creators/${c.seller.slug}`} className="font-bold text-white underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-cta">
                  {c.seller.name}
                </a>
              </p>
            </div>
            {c.ratingCount && c.ratingAverage ? (
              <a href="#reviews" className="mt-5 inline-flex items-center gap-2 text-sm text-white/90 hover:text-white" data-part="band-rating">
                <span className="text-base font-extrabold tabular-nums text-cta">{c.ratingAverage.toFixed(1)}</span>
                <Stars value={c.ratingAverage} size="sm" label={reviewStrings(locale).starsOf(c.ratingAverage)} />
                <span className="underline decoration-white/30 underline-offset-4">{reviewStrings(locale).ratingCount(c.ratingCount)}</span>
              </a>
            ) : null}
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2.5 text-sm font-medium text-white/85">
              {facts.map(([Glyph, text]) => (
                <li key={text} className="flex items-center gap-2">
                  <Glyph className="size-[18px] text-cta" aria-hidden="true" /> {text}
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <aside className="mt-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-10">
          <Reveal delay={0.08} className="lg:sticky lg:top-24">
            <Card className="buy-card overflow-hidden p-2 shadow-card">
              <Cover course={c} size="hero" />
              <div className="px-4 pb-4 pt-5 sm:px-5">
                <Price course={c} t={t} size="hero" />
                {c.totalPaise > 0 ? (
                  <dl className="mt-4 space-y-2 rounded-2xl bg-muted p-4 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t.priceBefore}</dt>
                      <dd className="font-medium tabular-nums">{rupees(c.pricePaise)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t.gst(gstPercent)}</dt>
                      <dd className="font-medium tabular-nums">{rupees(c.taxPaise)}</dd>
                    </div>
                    <div className="flex justify-between gap-4 border-t pt-2 font-bold">
                      <dt>{t.total}</dt>
                      <dd className="tabular-nums">{rupees(c.totalPaise)}</dd>
                    </div>
                  </dl>
                ) : null}
                {/* "Enroll now" with the total beside it, as the app's button
                    has it (S4-WEB-37) - set apart by space, never a dot. */}
                <Button asChild variant="cta" size="lg" className="mt-5 h-12 w-full gap-6 text-base">
                  <a href={`/courses/${c.slug}/checkout`} aria-describedby="buy-note" data-action="buy">
                    <span>{t.buy}</span>
                    <span className="font-extrabold tabular-nums">{rupees(c.totalPaise)}</span>
                  </a>
                </Button>
                <p className="mt-2.5 text-center text-xs text-muted-foreground" id="buy-note">
                  {t.buySoon}
                </p>
                <div className="mt-5 border-t pt-5">
                  <p className="text-sm font-bold">{t.includes}</p>
                  <ul className="mt-3 space-y-2.5 text-sm text-foreground/85">
                    {includes.map(([Glyph, text]) => (
                      <li key={text} className="flex items-start gap-2.5">
                        <Glyph className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {text}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </Card>
          </Reveal>
        </aside>

        <div className="flex min-w-0 flex-col gap-6 py-8 lg:col-start-1 lg:row-start-2 lg:py-10">
          <Reveal>
            <Card>
              <CardHeader>
                <CardTitle>{t.whatsInside}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-3.5 sm:grid-cols-2">
                  {[...includes.map(([, text]) => text), t.pointReviewed].map((text) => (
                    <li key={text} className="flex items-start gap-3 text-[15px]">
                      <span className="mt-0.5 flex size-6 flex-none items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                        <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                      </span>
                      {text}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </Reveal>
          <Reveal>
            <Card>
              <CardHeader>
                <CardTitle>{t.aboutCourse}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className={cn('max-w-prose whitespace-pre-line text-pretty text-[15px] leading-relaxed', c.summary ? 'text-foreground/85' : 'text-muted-foreground')}>
                  {c.summary ?? t.noSummary}
                </p>
              </CardContent>
            </Card>
          </Reveal>
          <Reveal>
            <Card id="reviews" className="scroll-mt-24">
              <CardHeader>
                <CardTitle>{reviewStrings(locale).reviewsTitle}</CardTitle>
                <p className="text-sm text-muted-foreground">{reviewStrings(locale).reviewsBody}</p>
              </CardHeader>
              <CardContent>
                <CourseReviews slug={c.slug} locale={locale} />
              </CardContent>
            </Card>
          </Reveal>
          <Reveal>
            <Card>
              <CardHeader>
                <CardTitle>{t.teacher}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <span className="flex size-16 flex-none items-center justify-center rounded-[22px] bg-primary text-xl font-extrabold text-primary-foreground" aria-hidden="true">
                  {monogram(c.seller.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-bold">{c.seller.name}</p>
                </div>
                <Button asChild variant="outline">
                  <a href={`/creators/${c.seller.slug}`}>
                    {t.viewProfile} <ArrowRight aria-hidden="true" />
                  </a>
                </Button>
              </CardContent>
            </Card>
          </Reveal>
        </div>
      </div>
      {data.more.length > 0 ? (
        <PageWrap>
          <section className="border-t pb-4 pt-12 sm:pt-14">
            <SectionHead title={t.moreFrom(c.seller.name)} href={`/creators/${c.seller.slug}`} linkLabel={t.seeAll} />
            <CourseGrid courses={data.more.slice(0, 4)} t={t} layout="shelf" />
          </section>
        </PageWrap>
      ) : null}
    </>
  );
}

export function CourseSkeleton({ t }: { t: Strings }) {
  const onBand = 'bg-white/15';
  return (
    <Loading label={t.browse}>
      <div className={courseGrid}>
        <section className={courseBand}>
          <Skeleton className={cn('h-4', onBand)} width={160} />
          <Skeleton className={cn('mt-6 h-6 rounded-button', onBand)} width={130} />
          <Skeleton className={cn('mt-4 h-10', onBand)} width="80%" />
          <Skeleton className={cn('mt-4 h-5', onBand)} width="65%" />
          <Skeleton className={cn('mt-6 h-10', onBand)} width={200} />
          <Skeleton className={cn('mt-6 h-5', onBand)} width="55%" />
        </section>
        <aside className="mt-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-10">
          <Card className="buy-card overflow-hidden p-2 shadow-card">
            <Skeleton className="aspect-video w-full rounded-cover" />
            <div className="px-4 pb-4 pt-5 sm:px-5">
              <Skeleton className="h-10" width={150} />
              <Skeleton className="mt-4 h-24 rounded-2xl" />
              <Skeleton className="mt-5 h-12 rounded-button" />
            </div>
          </Card>
        </aside>
        <div className="flex min-w-0 flex-col gap-6 py-8 lg:col-start-1 lg:row-start-2 lg:py-10">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardContent className="space-y-3">
                <Skeleton className="h-6" width={180} />
                <Skeleton className="h-4" width="90%" />
                <Skeleton className="h-4" width="75%" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </Loading>
  );
}

// ----------------------------------------------------------------- creator

function CreatorBand({ children }: { children: ReactNode }) {
  return (
    <section className={band}>
      <BandGlow />
      <div className="page-wrap flex flex-col gap-6 py-12 sm:flex-row sm:items-center sm:py-16">{children}</div>
    </section>
  );
}

export function CreatorView({ data, t }: { data: Loaded<MarketCreator>; t: Strings }) {
  if (data.kind !== 'ok') {
    const kind = failureKind(data);
    return (
      <PageWrap>
        <StateView kind={kind} t={t} action={kind === 'error' || kind === 'busy' ? { href: '', label: t.retry } : { href: '/search', label: t.browse }} />
      </PageWrap>
    );
  }
  const cr = data.data;
  return (
    <>
      <JsonLd data={[creatorJsonLd(cr), courseListJsonLd(cr.courses)]} />
      <CreatorBand>
        {cr.photoVersion ? (
          <img
            src={`/creators/${encodeURIComponent(cr.slug)}/photo?v=${encodeURIComponent(cr.photoVersion)}`}
            alt={cr.name}
            width={96}
            height={96}
            className="size-24 flex-none rounded-card bg-cta object-cover shadow-card ring-4 ring-white/20"
          />
        ) : (
          <span className="flex size-24 flex-none items-center justify-center rounded-card bg-cta text-3xl font-extrabold text-cta-foreground shadow-card" aria-hidden="true">
            {monogram(cr.name)}
          </span>
        )}
        <Reveal className="min-w-0">
          <Badge variant="onHero" className="mb-3">
            <GraduationCap aria-hidden="true" /> {t.teacher}
          </Badge>
          <h1 className="text-balance text-3xl font-extrabold tracking-tight sm:text-[44px]">{cr.name}</h1>
          <p className="mt-2 text-white/80">{t.creatorCourses(cr.courseCount)}</p>
          {cr.subjects && cr.subjects.length > 0 ? (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label={t.creatorTeaches}>
              {cr.subjects.map((x) => (
                <li key={x}>
                  <Badge variant="onHero">{x}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </Reveal>
      </CreatorBand>
      <PageWrap className="pt-12 sm:pt-14">
        {cr.bio ? (
          <section aria-labelledby="about-h" className="mb-12 max-w-3xl rounded-card border bg-card p-6 shadow-soft sm:p-8">
            <h2 id="about-h" className="text-xl font-extrabold tracking-tight">
              {t.creatorAbout(cr.name)}
            </h2>
            <p className="mt-3 whitespace-pre-line text-pretty leading-relaxed text-foreground/85">{cr.bio}</p>
          </section>
        ) : null}
        <SectionHead title={t.coursesTitle} />
        {cr.courses.length === 0 ? <StateView kind="empty" t={t} /> : <CourseGrid courses={cr.courses} t={t} />}
      </PageWrap>
    </>
  );
}

export function CreatorSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <CreatorBand>
        <Skeleton className="size-24 flex-none rounded-card bg-white/15" />
        <div className="flex-1">
          <Skeleton className="h-6 rounded-button bg-white/15" width={110} />
          <Skeleton className="mt-3 h-10 bg-white/15" width="60%" />
          <Skeleton className="mt-3 h-5 bg-white/15" width={140} />
        </div>
      </CreatorBand>
      <PageWrap className="pt-12 sm:pt-14">
        <Skeleton className="mb-6 h-8 sm:mb-8" width={160} />
        <CardSkeletons count={4} />
      </PageWrap>
    </Loading>
  );
}
