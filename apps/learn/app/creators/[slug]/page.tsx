import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brandApi } from '../../../src/brand';
import { getCreator } from '../../../src/market';
import { CreatorView } from '../../../src/views';
import { requestBrand } from '../../brand';
import { requestStrings } from '../../strings';

type Params = Promise<{ slug: string }>;

/** Only the brand's own teacher page on a white-label host (S4-PUB-24). */
const load = async (slug: string) => getCreator(slug, brandApi(await requestBrand()));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const creator = await load(slug);
  if (creator.kind !== 'ok') return { robots: { index: false, follow: true } };
  const { t } = await requestStrings();
  const title = creator.data.name;
  const description = `${creator.data.name}: ${t.creatorCourses(creator.data.courseCount)}.`;
  return {
    title,
    description,
    alternates: { canonical: `/creators/${creator.data.slug}` },
    openGraph: { type: 'profile', title, description },
  };
}

/** A teacher or school selling on the marketplace, and their courses. */
export default async function CreatorPage({ params }: { params: Params }) {
  const { slug } = await params;
  const [{ t }, creator] = await Promise.all([requestStrings(), load(slug)]);
  if (creator.kind === 'notFound') notFound();
  return <CreatorView data={creator} t={t} />;
}
