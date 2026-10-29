/**
 * Structured data for search engines (schema.org, as JSON-LD).
 *
 * A course page carries a `Course` with its provider, offer and one online
 * instance - the fields Google's course rich result requires. Only what the
 * catalogue actually says goes in: no invented rating, no invented student
 * count. The rating is learners' own (S4-API-34), and only once there is one. A rich result built on made-up numbers is a manual action waiting.
 */
import type { MarketCourse, MarketCreator } from './market.ts';
import { absolute, siteName } from './site.ts';

type Json = Record<string, unknown>;

export function courseJsonLd(course: MarketCourse): Json {
  const url = absolute(`/courses/${course.slug}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    '@id': url,
    url,
    name: course.title,
    description: course.summary ?? `${course.title}, a course by ${course.seller.name}.`,
    inLanguage: course.language,
    ...(course.subjectLabel ? { about: course.subjectLabel } : {}),
    ...(course.classLabel ? { educationalLevel: course.classLabel } : {}),
    numberOfLessons: course.lessonCount,
    ...(course.ratingCount && course.ratingAverage
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: course.ratingAverage,
            ratingCount: course.ratingCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    datePublished: course.listedAt,
    provider: {
      '@type': 'Organization',
      name: course.seller.name,
      url: absolute(`/creators/${course.seller.slug}`),
    },
    offers: {
      '@type': 'Offer',
      category: course.totalPaise === 0 ? 'Free' : 'Paid',
      price: (course.totalPaise / 100).toFixed(2),
      priceCurrency: 'INR',
      availability: 'https://schema.org/InStock',
      url,
    },
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'Online',
      courseWorkload: `${course.lessonCount} lessons`,
    },
  };
}

export function breadcrumbJsonLd(trail: { name: string; path: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.name,
      item: absolute(step.path),
    })),
  };
}

/** The home page: the site, with a search box search engines can show. */
export function websiteJsonLd(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName(),
    url: absolute('/'),
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absolute('/search')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** A list of courses (home, a creator): a carousel-eligible ItemList of URLs. */
export function courseListJsonLd(courses: MarketCourse[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: courses.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: absolute(`/courses/${c.slug}`),
    })),
  };
}

export function creatorJsonLd(creator: MarketCreator): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: creator.name,
    url: absolute(`/creators/${creator.slug}`),
  };
}

/**
 * JSON for a `<script type="application/ld+json">`. `<` is escaped so a
 * course titled "</script><script>..." stays data: JSON.stringify alone would
 * let a seller's title end the script element.
 */
export function jsonLdText(data: Json | Json[]): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/** A meta description: one line, at most 160 characters, cut at a word. */
export function describe(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:-]+$/, '')}…`;
}
