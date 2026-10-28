import type { Metadata } from 'next';
import { loadHome } from '../src/load';
import { HomeView } from '../src/views';
import { requestStrings } from './strings';

/** The home page: hero search, categories, the newest courses, two category shelves. */
export async function generateMetadata(): Promise<Metadata> {
  const home = await loadHome();
  return {
    alternates: { canonical: '/' },
    // A home page drawn as an error must not replace the real one in an index.
    ...(home.newest.kind !== 'ok' ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function HomePage() {
  const [{ t }, data] = await Promise.all([requestStrings(), loadHome()]);
  return <HomeView data={data} t={t} />;
}
