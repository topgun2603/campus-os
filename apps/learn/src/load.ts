/**
 * What each page fetches. Separate from the route files so the tests can run
 * the same loading with a fake fetch, including one that is down.
 */
import type { ApiOptions } from './market.ts';
import { EMPTY_QUERY, getCourse, getCreator, listCategories, listCourses, listShorts, parseSearch } from './market.ts';
import type { CourseData, HomeData, SearchData } from './views.tsx';

/**
 * [withShorts] false on a white-label host that lists only its own courses
 * (S4-PUB-24): shorts are the whole marketplace's, so its home has none.
 */
export async function loadHome(opts?: ApiOptions, withShorts = true): Promise<HomeData> {
  const [categories, newest, shortsPage] = await Promise.all([
    listCategories(opts),
    listCourses({ ...EMPTY_QUERY, sort: 'newest' }, opts, 8),
    withShorts ? listShorts(null, opts) : Promise.resolve(null),
  ]);
  const shorts = shortsPage?.kind === 'ok' ? shortsPage.data.items.slice(0, 10) : [];
  const shelves: HomeData['shelves'] = [];
  if (categories.kind === 'ok' && newest.kind === 'ok' && newest.data.items.length > 0) {
    const biggest = [...categories.data.items]
      .filter((c) => c.courseCount >= 2)
      .sort((a, b) => b.courseCount - a.courseCount)
      .slice(0, 2);
    const rows = await Promise.all(biggest.map((c) => listCourses({ ...EMPTY_QUERY, category: c.slug }, opts, 4)));
    rows.forEach((r, i) => {
      const category = biggest[i];
      if (category && r.kind === 'ok' && r.data.items.length > 0) shelves.push({ category, courses: r.data.items });
    });
  }
  return { categories, newest, shelves, shorts };
}

export async function loadSearch(params: Record<string, string | string[] | undefined>, opts?: ApiOptions): Promise<SearchData> {
  const query = parseSearch(params);
  const [categories, results] = await Promise.all([listCategories(opts), listCourses(query, opts)]);
  return { query, categories, results };
}

export async function loadCourse(slug: string, opts?: ApiOptions): Promise<CourseData> {
  const course = await getCourse(slug, opts);
  if (course.kind !== 'ok') return { course, more: [], categoryName: null };
  const [creator, categories] = await Promise.all([getCreator(course.data.seller.slug, opts), listCategories(opts)]);
  return {
    course,
    more: creator.kind === 'ok' ? creator.data.courses.filter((c) => c.id !== course.data.id) : [],
    categoryName:
      categories.kind === 'ok'
        ? (categories.data.items.find((c) => c.slug === course.data.categorySlug)?.name ?? null)
        : null,
  };
}
