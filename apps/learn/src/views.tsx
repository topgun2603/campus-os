/**
 * The four pages, as functions of what the API returned.
 *
 * The route files under app/ fetch and pass the results in; everything a
 * visitor sees is decided here, so the tests can render each screen state from
 * a plain object without a Next runtime or a network.
 */
import type { ReactNode } from 'react';
import type { Strings } from './i18n.ts';
import { languageName } from './i18n.ts';
import type { Loaded, MarketCategory, MarketCategoryList, MarketCourse, MarketCoursePage, MarketCreator, SearchQuery } from './market.ts';
import { isFiltered, LANGUAGES, monogram, rupees, searchHref } from './market.ts';
import { breadcrumbJsonLd, courseJsonLd, courseListJsonLd, creatorJsonLd, websiteJsonLd } from './seo.ts';
import { FiltersBox, PressLink, Reveal, Shimmer } from './ui/motion.tsx';
import type { StateKind } from './ui/parts.tsx';
import { CardSkeletons, CategoryChips, Cover, CourseGrid, Icon, JsonLd, Loading, SectionHead, StateView } from './ui/parts.tsx';

/** The state a failed read draws. */
export function failureKind(result: Exclude<Loaded<unknown>, { kind: 'ok' }>): StateKind {
  if (result.kind === 'notFound') return 'notFound';
  if (result.kind === 'noPermission') return 'noPermission';
  return result.reason === 'busy' ? 'busy' : 'error';
}

// -------------------------------------------------------------------- home

export interface HomeData {
  categories: Loaded<MarketCategoryList>;
  newest: Loaded<MarketCoursePage>;
  /** Up to two of the biggest categories, each with its courses. */
  shelves: { category: MarketCategory; courses: MarketCourse[] }[];
}

function Hero({ t, children }: { t: Strings; children?: ReactNode }) {
  return (
    <section className="hero">
      <div className="hero-inner">
        <Reveal className="hero-copy">
          <p className="eyebrow">{t.tagline}</p>
          <h1 className="hero-title">{t.heroTitle}</h1>
          <p className="hero-body">{t.heroBody}</p>
          <form action="/search" method="get" role="search" className="hero-search">
            <label htmlFor="hero-q" className="sr-only">
              {t.searchHint}
            </label>
            <span className="hero-search-icon">{Icon.search(20)}</span>
            <input id="hero-q" name="q" type="search" placeholder={t.searchHint} autoComplete="off" enterKeyHint="search" maxLength={100} />
            <button type="submit" className="btn btn-cta">
              {t.searchButton}
            </button>
          </form>
          {children}
        </Reveal>
        <div className="hero-art" aria-hidden="true">
          <HeroArt />
        </div>
      </div>
    </section>
  );
}

/** Three stacked course covers, floating. Pure decoration. */
function HeroArt() {
  return (
    <div className="hero-stack">
      {[2, 0, 1].map((i, n) => (
        <div key={i} className={`hero-card hero-card-${n}`} style={{ background: `linear-gradient(135deg, var(--learn-cover${i}-from), var(--learn-cover${i}-to))` }}>
          <span className="hero-card-play">{Icon.play(28)}</span>
          <span className="hero-card-bar" />
          <span className="hero-card-bar hero-card-bar-short" />
        </div>
      ))}
      <span className="hero-progress">
        <span />
      </span>
    </div>
  );
}

export function HomeView({ data, t }: { data: HomeData; t: Strings }) {
  const cats = data.categories.kind === 'ok' ? data.categories.data.items.filter((c) => c.courseCount > 0) : [];
  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      <Hero t={t}>
        {cats.length > 0 ? (
          <div className="hero-chips">
            <CategoryChips categories={cats.slice(0, 5)} hrefFor={(slug) => searchHref({ ...emptyQuery, category: slug })} />
          </div>
        ) : null}
      </Hero>
      <div className="page">
        {data.newest.kind !== 'ok' ? (
          <StateView kind={failureKind(data.newest)} t={t} action={{ href: '/', label: t.retry }} />
        ) : data.newest.data.items.length === 0 ? (
          <StateView kind="empty" t={t} />
        ) : (
          <>
            {cats.length > 0 ? (
              <section className="section" id="categories" aria-labelledby="cat-h">
                <div className="section-head">
                  <h2 id="cat-h">{t.categoriesTitle}</h2>
                </div>
                <ul className="category-grid">
                  {cats.map((c, i) => (
                    <li key={c.slug}>
                      <PressLink href={searchHref({ ...emptyQuery, category: c.slug })} className={`category-tile tone-${i % 6}`}>
                        <span className="category-mono" aria-hidden="true">
                          {monogram(c.name)}
                        </span>
                        <span className="category-name">{c.name}</span>
                        <span className="category-count">{t.courseCount(c.courseCount)}</span>
                      </PressLink>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section className="section" aria-label={t.newest}>
              <SectionHead title={t.newest} href={searchHref({ ...emptyQuery, sort: 'newest' })} linkLabel={t.seeAll} />
              <CourseGrid courses={data.newest.data.items} t={t} />
              <JsonLd data={courseListJsonLd(data.newest.data.items)} />
            </section>
            {data.shelves.map((s) => (
              <section className="section" key={s.category.slug} aria-label={s.category.name}>
                <SectionHead title={s.category.name} href={searchHref({ ...emptyQuery, category: s.category.slug })} linkLabel={t.seeAll} />
                <CourseGrid courses={s.courses} t={t} />
              </section>
            ))}
          </>
        )}
      </div>
    </>
  );
}

export function HomeSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <Hero t={t} />
      <div className="page">
        <section className="section">
          <div className="section-head">
            <Shimmer className="sk sk-heading" />
          </div>
          <CardSkeletons count={8} />
        </section>
      </div>
    </Loading>
  );
}

const emptyQuery: SearchQuery = { q: '', category: null, language: null, price: null, sort: null, cursor: null };

// ------------------------------------------------------------------ search

export interface SearchData {
  query: SearchQuery;
  categories: Loaded<MarketCategoryList>;
  results: Loaded<MarketCoursePage>;
}

function Facets({ query, categories, t }: { query: SearchQuery; categories: MarketCategory[]; t: Strings }) {
  const sorts: [string, string][] = [
    ...(query.q ? ([['relevance', t.sortRelevance]] as [string, string][]) : []),
    ['newest', t.sortNewest],
    ['price_asc', t.sortPriceAsc],
    ['price_desc', t.sortPriceDesc],
  ];
  const prices: [string, string][] = [
    ['free', t.priceFree],
    ['under500', t.priceUnder500],
    ['500to2000', t.price500to2000],
    ['over2000', t.priceOver2000],
  ];
  return (
    <form action="/search" method="get" className="facets">
      {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
      <label className="facet">
        <span className="facet-title">{t.sortBy}</span>
        <select name="sort" defaultValue={query.sort ?? (query.q ? 'relevance' : 'newest')}>
          {sorts.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {categories.length > 0 ? (
        <fieldset className="facet">
          <legend className="facet-title">{t.categories}</legend>
          <label className="radio">
            <input type="radio" name="category" value="" defaultChecked={!query.category} /> {t.anyOption}
          </label>
          {categories.map((c) => (
            <label className="radio" key={c.slug}>
              <input type="radio" name="category" value={c.slug} defaultChecked={query.category === c.slug} /> {c.name}
              <span className="chip-count">{c.courseCount}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <fieldset className="facet">
        <legend className="facet-title">{t.priceFacet}</legend>
        <label className="radio">
          <input type="radio" name="price" value="" defaultChecked={!query.price} /> {t.anyOption}
        </label>
        {prices.map(([v, l]) => (
          <label className="radio" key={v}>
            <input type="radio" name="price" value={v} defaultChecked={query.price === v} /> {l}
          </label>
        ))}
      </fieldset>
      <fieldset className="facet">
        <legend className="facet-title">{t.languageFacet}</legend>
        <label className="radio">
          <input type="radio" name="language" value="" defaultChecked={!query.language} /> {t.anyOption}
        </label>
        {LANGUAGES.map((l) => (
          <label className="radio" key={l}>
            <input type="radio" name="language" value={l} defaultChecked={query.language === l} /> {languageName(l)}
          </label>
        ))}
      </fieldset>
      <button type="submit" className="btn btn-primary btn-block">
        {t.apply}
      </button>
    </form>
  );
}

function SearchShell({ query, categories, t, heading, children }: {
  query: SearchQuery;
  categories: MarketCategory[];
  t: Strings;
  heading: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="page search-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href="/">{t.home}</a> <span aria-hidden="true">/</span> <span>{t.allCourses}</span>
      </nav>
      <div className="search-head">{heading}</div>
      {categories.length > 0 ? (
        <div className="search-chips">
          <CategoryChips
            categories={categories}
            current={query.category}
            hrefFor={(slug) => searchHref(query, { category: slug })}
            allLabel={t.allCourses}
            allHref={searchHref(query, { category: null })}
          />
        </div>
      ) : null}
      <div className="search-layout">
        <aside className="search-side">
          <FiltersBox summary={<>{Icon.filter(18)} {t.filters}</>}>
            <Facets query={query} categories={categories} t={t} />
          </FiltersBox>
        </aside>
        <div className="search-main">{children}</div>
      </div>
    </div>
  );
}

export function SearchView({ data, t }: { data: SearchData; t: Strings }) {
  const { query, results } = data;
  const categories = data.categories.kind === 'ok' ? data.categories.data.items.filter((c) => c.courseCount > 0) : [];
  const title = query.q ? t.resultsFor(query.q) : (categories.find((c) => c.slug === query.category)?.name ?? t.allCourses);
  const heading = (
    <>
      <h1>{title}</h1>
      {results.kind === 'ok' && results.data.items.length > 0 ? (
        <p className="search-count">{t.results(results.data.items.length, Boolean(results.data.nextCursor))}</p>
      ) : null}
    </>
  );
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
        <CourseGrid courses={results.data.items} t={t} />
        {results.data.nextCursor ? (
          <div className="more">
            <a className="btn btn-ghost" href={searchHref(query, { cursor: results.data.nextCursor })} rel="next">
              {t.showMore}
            </a>
          </div>
        ) : null}
      </>
    );
  }
  return (
    <SearchShell query={query} categories={categories} t={t} heading={heading}>
      {body}
    </SearchShell>
  );
}

export function SearchSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <div className="page search-page">
        <nav className="crumbs">
          <Shimmer className="sk sk-line sk-small" width={140} />
        </nav>
        <div className="search-head">
          <Shimmer className="sk sk-heading" />
        </div>
        <div className="search-layout">
          <aside className="search-side">
            <div className="facets-box">
              {Array.from({ length: 4 }, (_, i) => (
                <Shimmer key={i} className="sk sk-facet" />
              ))}
            </div>
          </aside>
          <div className="search-main">
            <CardSkeletons count={6} />
          </div>
        </div>
      </div>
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

export function CourseView({ data, t }: { data: CourseData; t: Strings }) {
  if (data.course.kind !== 'ok') {
    const kind = failureKind(data.course);
    return (
      <div className="page">
        <StateView kind={kind} t={t} action={kind === 'error' || kind === 'busy' ? { href: '', label: t.retry } : { href: '/search', label: t.browse }} />
      </div>
    );
  }
  const c = data.course.data;
  const gstPercent = `${(c.gstRateBp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
  const trail = [
    { name: t.home, path: '/' },
    ...(c.categorySlug && data.categoryName ? [{ name: data.categoryName, path: `/search?category=${c.categorySlug}` }] : []),
    { name: c.title, path: `/courses/${c.slug}` },
  ];
  return (
    <>
      <JsonLd data={[courseJsonLd(c), breadcrumbJsonLd(trail)]} />
      <section className="course-hero">
        <div className="course-hero-inner">
          <nav className="crumbs crumbs-light" aria-label="Breadcrumb">
            {trail.slice(0, -1).map((s) => (
              <span key={s.path}>
                <a href={s.path}>{s.name}</a> <span aria-hidden="true">/</span>{' '}
              </span>
            ))}
          </nav>
          <Reveal>
            <h1 className="course-title">{c.title}</h1>
            {c.summary ? <p className="course-lede">{c.summary}</p> : null}
            <p className="course-byline">
              {t.by}{' '}
              <a href={`/creators/${c.seller.slug}`} className="course-seller">
                {c.seller.name}
              </a>
            </p>
            <ul className="course-facts">
              <li>
                {Icon.play(18)} {t.lessons(c.lessonCount)}
              </li>
              <li>
                {Icon.globe(18)} {languageName(c.language)}
              </li>
              {c.classLabel ? (
                <li>
                  {Icon.cap(18)} {c.classLabel}
                </li>
              ) : null}
              {c.subjectLabel ? (
                <li>
                  {Icon.book(18)} {c.subjectLabel}
                </li>
              ) : null}
            </ul>
          </Reveal>
        </div>
      </section>
      <div className="page course-layout">
        <aside className="buy-card-wrap">
          <Reveal className="card buy-card" delay={0.1}>
            <Cover course={c} size="hero" />
            <div className="buy-body">
              <p className="buy-price">{c.totalPaise === 0 ? t.free : rupees(c.totalPaise)}</p>
              {c.totalPaise > 0 ? (
                <dl className="buy-breakdown">
                  <div>
                    <dt>{t.priceBefore}</dt>
                    <dd>{rupees(c.pricePaise)}</dd>
                  </div>
                  <div>
                    <dt>{t.gst(gstPercent)}</dt>
                    <dd>{rupees(c.taxPaise)}</dd>
                  </div>
                  <div className="buy-total">
                    <dt>{t.total}</dt>
                    <dd>{rupees(c.totalPaise)}</dd>
                  </div>
                </dl>
              ) : null}
              <button type="button" className="btn btn-cta btn-block" disabled aria-describedby="buy-note">
                {t.buy}
              </button>
              <p className="buy-note" id="buy-note">
                {t.buySoon}
              </p>
            </div>
          </Reveal>
        </aside>
        <div className="course-main">
          <Reveal className="card panel">
            <h2>{t.whatsInside}</h2>
            <ul className="inside">
              <li>
                <span className="inside-icon">{Icon.play(20)}</span> {t.insideLessons(c.lessonCount)}
              </li>
              <li>
                <span className="inside-icon">{Icon.globe(20)}</span> {t.insideLanguage(languageName(c.language))}
              </li>
              <li>
                <span className="inside-icon">{Icon.device(20)}</span> {t.insideDevices}
              </li>
            </ul>
          </Reveal>
          <Reveal className="card panel">
            <h2>{t.aboutCourse}</h2>
            <p className="prose">{c.summary ?? t.noSummary}</p>
          </Reveal>
          <Reveal className="card panel teacher">
            <h2>{t.teacher}</h2>
            <div className="teacher-row">
              <span className="avatar" aria-hidden="true">
                {monogram(c.seller.name)}
              </span>
              <div>
                <p className="teacher-name">{c.seller.name}</p>
                <a className="section-link" href={`/creators/${c.seller.slug}`}>
                  {t.viewProfile} {Icon.arrow(16)}
                </a>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
      {data.more.length > 0 ? (
        <div className="page">
          <section className="section">
            <SectionHead title={t.moreFrom(c.seller.name)} href={`/creators/${c.seller.slug}`} linkLabel={t.seeAll} />
            <CourseGrid courses={data.more.slice(0, 4)} t={t} />
          </section>
        </div>
      ) : null}
    </>
  );
}

export function CourseSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <section className="course-hero">
        <div className="course-hero-inner">
          <Shimmer className="sk sk-line sk-on-hero sk-small" width={160} />
          <Shimmer className="sk sk-on-hero sk-title" />
          <Shimmer className="sk sk-on-hero sk-line" width="70%" />
          <Shimmer className="sk sk-on-hero sk-line" width="40%" />
        </div>
      </section>
      <div className="page course-layout">
        <aside className="buy-card-wrap">
          <div className="card buy-card">
            <Shimmer className="sk cover cover-hero" />
            <div className="buy-body">
              <Shimmer className="sk sk-heading" />
              <Shimmer className="sk sk-button" />
            </div>
          </div>
        </aside>
        <div className="course-main">
          {[0, 1].map((i) => (
            <div key={i} className="card panel">
              <Shimmer className="sk sk-heading" />
              <Shimmer className="sk sk-line" width="90%" />
              <Shimmer className="sk sk-line" width="75%" />
            </div>
          ))}
        </div>
      </div>
    </Loading>
  );
}

// ----------------------------------------------------------------- creator

export function CreatorView({ data, t }: { data: Loaded<MarketCreator>; t: Strings }) {
  if (data.kind !== 'ok') {
    const kind = failureKind(data);
    return (
      <div className="page">
        <StateView kind={kind} t={t} action={kind === 'error' || kind === 'busy' ? { href: '', label: t.retry } : { href: '/search', label: t.browse }} />
      </div>
    );
  }
  const cr = data.data;
  return (
    <>
      <JsonLd data={[creatorJsonLd(cr), courseListJsonLd(cr.courses)]} />
      <section className="creator-hero">
        <Reveal className="creator-hero-inner">
          <span className="avatar avatar-lg" aria-hidden="true">
            {monogram(cr.name)}
          </span>
          <div>
            <p className="eyebrow">{t.teacher}</p>
            <h1 className="creator-name">{cr.name}</h1>
            <p className="creator-count">{t.creatorCourses(cr.courseCount)}</p>
          </div>
        </Reveal>
      </section>
      <div className="page">
        {cr.courses.length === 0 ? <StateView kind="empty" t={t} /> : <CourseGrid courses={cr.courses} t={t} />}
      </div>
    </>
  );
}

export function CreatorSkeleton({ t }: { t: Strings }) {
  return (
    <Loading label={t.browse}>
      <section className="creator-hero">
        <div className="creator-hero-inner">
          <Shimmer className="sk avatar avatar-lg" />
          <div style={{ flex: 1 }}>
            <Shimmer className="sk sk-on-hero sk-title" />
            <Shimmer className="sk sk-on-hero sk-line" width={120} />
          </div>
        </div>
      </section>
      <div className="page">
        <CardSkeletons count={4} />
      </div>
    </Loading>
  );
}
