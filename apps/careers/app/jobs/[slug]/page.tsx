import type { Metadata } from 'next';
import { salaryText } from '../../../src/careers-api';
import { loadJob } from '../../../src/load';
import { describe } from '../../../src/seo';
import { JobView } from '../../../src/views/job';

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 60;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { job } = await loadJob(slug);
  if (job.kind !== 'ok') return { title: 'Job not found', robots: { index: false, follow: true } };
  const j = job.data;
  const title = `${j.title} at ${j.school.name}, ${j.school.city}`;
  return {
    title,
    description: describe(`${salaryText(j.salary)} a month. ${j.summary}`),
    alternates: { canonical: `/jobs/${j.slug}` },
    openGraph: { title, type: 'article' },
  };
}

export default async function JobPage({ params }: Props) {
  const { slug } = await params;
  return <JobView data={await loadJob(slug)} />;
}
