import type { Metadata } from 'next';
import { describe } from '../../src/seo';
import { loadSearch } from '../../src/load';
import { parseSearch } from '../../src/market';
import { SearchView } from '../../src/views';
import { requestStrings } from '../strings';

type Params = Promise<Record<string, string | string[] | undefined>>;

/**
 * Search with facets. A plain GET form, so it works before JavaScript and a
 * result page is a link someone can share.
 *
 * Indexing: one category is a real landing page ("Exam preparation courses")
 * and is indexed with its own canonical; a free-text query, a price band or a
 * second page is thin, duplicate content and is `noindex, follow`.
 */
export async function generateMetadata({ searchParams }: { searchParams: Params }): Promise<Metadata> {
  const query = parseSearch(await searchParams);
  const { t } = await requestStrings();
  const landing = !query.q && !query.price && !query.language && !query.sort && !query.cursor;
  const canonical = query.category ? `/search?category=${query.category}` : '/search';
  const title = query.q ? t.resultsFor(query.q) : t.allCourses;
  return {
    title,
    description: describe(t.heroBody),
    alternates: { canonical },
    robots: landing ? undefined : { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: { searchParams: Params }) {
  const [{ t }, data] = await Promise.all([requestStrings(), loadSearch(await searchParams)]);
  return <SearchView data={data} t={t} />;
}
