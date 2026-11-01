import type { Metadata } from 'next';
import { brandApi, showsMarketplace } from '../src/brand';
import { loadHome } from '../src/load';
import { HomeView } from '../src/views';
import { requestBrand } from './brand';
import { requestStrings } from './strings';

/** The home page: hero search, categories, the newest courses, two category shelves. */
/** On a white-label host, the brand's own courses (S4-PUB-24). */
async function load() {
  const brand = await requestBrand();
  return loadHome(brandApi(brand), showsMarketplace(brand));
}

export async function generateMetadata(): Promise<Metadata> {
  const home = await load();
  return {
    alternates: { canonical: '/' },
    // A home page drawn as an error must not replace the real one in an index.
    ...(home.newest.kind !== 'ok' ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function HomePage() {
  const [{ t }, data] = await Promise.all([requestStrings(), load()]);
  return <HomeView data={data} t={t} />;
}
