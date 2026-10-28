/**
 * The site's building blocks. Server components: plain markup, so a page is
 * complete HTML before any JavaScript arrives. Motion comes from the client
 * wrappers in ./motion.
 */
import type { ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { languageName } from '../i18n.ts';
import type { MarketCategory, MarketCourse } from '../market.ts';
import { coverIndex, monogram, rupees } from '../market.ts';
import { jsonLdText } from '../seo.ts';
import { LiftLink, PressLink, Reveal, Shimmer, StaggerGrid, StaggerItem } from './motion.tsx';

// ------------------------------------------------------------------ icons

const icon = (d: ReactNode, size = 20) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

export const Icon = {
  search: (s?: number) => icon(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>, s),
  play: (s?: number) => icon(<><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5z" fill="currentColor" /></>, s),
  globe: (s?: number) => icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>, s),
  device: (s?: number) => icon(<><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M11 17h2" /></>, s),
  cap: (s?: number) => icon(<><path d="m2 9 10-5 10 5-10 5z" /><path d="M6 11v5c3 2.5 9 2.5 12 0v-5" /></>, s),
  book: (s?: number) => icon(<><path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5" /></>, s),
  arrow: (s?: number) => icon(<path d="M5 12h14m-6-6 6 6-6 6" />, s),
  cloudOff: (s?: number) => icon(<><path d="m2 2 20 20" /><path d="M5.8 8.2A5 5 0 0 0 7 18h10.5M20.5 15.5A3.5 3.5 0 0 0 17 10h-.5A6 6 0 0 0 9.4 6.1" /></>, s),
  alert: (s?: number) => icon(<><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17.5v.5" /></>, s),
  lock: (s?: number) => icon(<><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>, s),
  shelf: (s?: number) => icon(<><path d="M3 20h18M5 20V8h3v12M10 20V5h3v15M15.5 20l-1-11 3-.5 2 11.3" /></>, s),
  filter: (s?: number) => icon(<path d="M4 5h16l-6 8v6l-4-2v-4z" />, s),
};

/** The leaf mark. Drawn, not an image, so it takes the theme's colours. */
export function Logo({ name }: { name: string }) {
  return (
    <span className="logo">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="var(--learn-base)" />
        <path d="M9 22c0-8 6-13 14-13 0 8-5 14-13 14" fill="var(--learn-cta)" />
        <path d="M10 23c3-5 6-8 10-10" stroke="var(--learn-base)" strokeWidth="2" strokeLinecap="round" fill="none" />
      </svg>
      <span className="logo-word">{name}</span>
    </span>
  );
}

// ------------------------------------------------------------------ cover

/**
 * A course's face without a photograph: one of the six brand cover palettes,
 * the subject as a monogram, and a soft pattern. Decorative; the title is in
 * the card's text for screen readers.
 */
export function Cover({ course, size = 'card' }: { course: Pick<MarketCourse, 'slug' | 'title' | 'subjectLabel'>; size?: 'card' | 'hero' }) {
  const i = coverIndex(course.slug);
  return (
    <div className={`cover cover-${size}`} style={{ background: `linear-gradient(135deg, var(--learn-cover${i}-from), var(--learn-cover${i}-to))` }} aria-hidden="true">
      <svg className="cover-pattern" viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
        <circle cx="170" cy="18" r="46" fill="rgba(255,255,255,0.10)" />
        <circle cx="20" cy="120" r="54" fill="rgba(255,255,255,0.08)" />
        <path d="M0 86 Q50 60 100 82 T200 74" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
      </svg>
      <span className="cover-mono">{monogram(course.subjectLabel ?? course.title)}</span>
      {course.subjectLabel ? <span className="cover-subject">{course.subjectLabel}</span> : null}
    </div>
  );
}

export function Price({ course, t }: { course: MarketCourse; t: Strings }) {
  if (course.totalPaise === 0) return <span className="price price-free">{t.free}</span>;
  return (
    <span className="price">
      {rupees(course.totalPaise)} <span className="price-note">{t.inclGst}</span>
    </span>
  );
}

export function CourseCard({ course, t }: { course: MarketCourse; t: Strings }) {
  return (
    <LiftLink href={`/courses/${course.slug}`} className="card course-card">
      <Cover course={course} />
      <div className="course-card-body">
        <h3 className="course-card-title">{course.title}</h3>
        <p className="course-card-seller">
          {t.by} {course.seller.name}
        </p>
        <p className="course-card-meta">
          <span>{t.lessons(course.lessonCount)}</span>
          {course.classLabel ? <span>{course.classLabel}</span> : null}
          <span>{languageName(course.language)}</span>
        </p>
        <Price course={course} t={t} />
      </div>
    </LiftLink>
  );
}

export function CourseGrid({ courses, t }: { courses: MarketCourse[]; t: Strings }) {
  return (
    <StaggerGrid className="course-grid">
      {courses.map((c) => (
        <StaggerItem key={c.id} className="course-grid-item">
          <CourseCard course={c} t={t} />
        </StaggerItem>
      ))}
    </StaggerGrid>
  );
}

export function CategoryChips({ categories, current, hrefFor, allLabel, allHref }: {
  categories: MarketCategory[];
  current?: string | null;
  hrefFor: (slug: string) => string;
  allLabel?: string;
  allHref?: string;
}) {
  return (
    <ul className="chips">
      {allLabel && allHref ? (
        <li>
          <PressLink href={allHref} className="chip" current={!current}>
            {allLabel}
          </PressLink>
        </li>
      ) : null}
      {categories.map((c) => (
        <li key={c.slug}>
          <PressLink href={hrefFor(c.slug)} className="chip" current={current === c.slug}>
            {c.name} <span className="chip-count">{c.courseCount}</span>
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
  const map: Record<StateKind, { title: string; body: string; glyph: ReactNode; tone: string }> = {
    empty: { title: t.emptyTitle, body: t.emptyBody, glyph: Icon.shelf(34), tone: 'calm' },
    noMatch: { title: t.noMatchTitle, body: t.noMatchBody, glyph: Icon.search(34), tone: 'calm' },
    error: { title: t.errorTitle, body: t.errorBody, glyph: Icon.alert(34), tone: 'warn' },
    busy: { title: t.busyTitle, body: t.busyBody, glyph: Icon.alert(34), tone: 'warn' },
    offline: { title: t.offlineTitle, body: t.offlineBody, glyph: Icon.cloudOff(34), tone: 'calm' },
    noPermission: { title: t.noPermissionTitle, body: t.noPermissionBody, glyph: Icon.lock(34), tone: 'calm' },
    notFound: { title: t.notFoundTitle, body: t.notFoundBody, glyph: Icon.book(34), tone: 'calm' },
  };
  const s = map[kind];
  const role = kind === 'error' || kind === 'busy' ? 'alert' : 'status';
  return (
    <Reveal className={`state state-${s.tone}`}>
      <div role={role} data-state={kind}>
        <span className="state-glyph">{s.glyph}</span>
        <h2 className="state-title">{s.title}</h2>
        <p className="state-body">{s.body}</p>
        {action ? (
          <a className="btn btn-primary" href={action.href}>
            {action.label}
          </a>
        ) : null}
      </div>
    </Reveal>
  );
}

// -------------------------------------------------------------- skeletons

/** A grid of card skeletons, the same boxes the real cards fill. */
export function CardSkeletons({ count = 8 }: { count?: number }) {
  return (
    <ul className="course-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="course-grid-item">
          <div className="card course-card">
            <Shimmer className="sk cover cover-card" />
            <div className="course-card-body">
              <Shimmer className="sk sk-line" width="88%" />
              <Shimmer className="sk sk-line" width="60%" />
              <Shimmer className="sk sk-line sk-small" width="45%" />
              <Shimmer className="sk sk-line" width="30%" />
            </div>
          </div>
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

export function SectionHead({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {href && linkLabel ? (
        <a className="section-link" href={href}>
          {linkLabel} {Icon.arrow(16)}
        </a>
      ) : null}
    </div>
  );
}
