import type { Metadata } from 'next';
import { describe } from '../../src/seo';
import { brandApi } from '../../src/brand';
import { loadSearch } from '../../src/load';
import { parseSearch } from '../../src/market';
import { SearchView } from '../../src/views';
import { requestBrand } from '../brand';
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
  // On a white-label host, the brand's own courses only (S4-PUB-24).
  const [{ t }, brand] = await Promise.all([requestStrings(), requestBrand()]);
  const data = await loadSearch(await searchParams, brandApi(brand));
  return <SearchView data={data} t={t} />;
}
