import type { Metadata } from 'next';
import { ApplyScreen } from '../../../../src/candidate/apply';
import { loadJob } from '../../../../src/load';
import { JobView } from '../../../../src/views/job';

type Props = { params: Promise<{ slug: string }> };

export const metadata: Metadata = { title: 'Apply', robots: { index: false, follow: false } };

/** The job is public and read here; the candidate's own half is read in the browser. A job that is gone draws the job page's own state. */
export default async function ApplyPage({ params }: Props) {
  const { slug } = await params;
  const data = await loadJob(slug);
  if (data.job.kind !== 'ok') return <JobView data={data} />;
  return <ApplyScreen job={data.job.data} />;
}
