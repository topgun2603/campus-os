import type { Metadata } from 'next';
import { loadSchool } from '../../../src/load';
import { describe } from '../../../src/seo';
import { SchoolView } from '../../../src/views/school';

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { school } = await loadSchool(slug);
  if (school.kind !== 'ok') return { title: 'School not found', robots: { index: false, follow: true } };
  const s = school.data;
  return {
    title: `Jobs at ${s.name}, ${s.city}`,
    description: describe(`${s.jobs.length} open roles. ${s.tagline} ${s.about[0] ?? ''}`),
    alternates: { canonical: `/schools/${s.slug}` },
  };
}

export default async function SchoolPage({ params }: Props) {
  const { slug } = await params;
  return <SchoolView data={await loadSchool(slug)} />;
}
