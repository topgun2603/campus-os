import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCreator } from '../../../src/market';
import { CreatorView } from '../../../src/views';
import { requestStrings } from '../../strings';

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const creator = await getCreator(slug);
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
  const [{ t }, creator] = await Promise.all([requestStrings(), getCreator(slug)]);
  if (creator.kind === 'notFound') notFound();
  return <CreatorView data={creator} t={t} />;
}
