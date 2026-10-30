import type { Metadata } from 'next';
import { renderStudio } from '../../render';

export const metadata: Metadata = { title: 'Review work', robots: { index: false, follow: false } };

/** One piece of handed-in work, and its review (S4-PUB-16). */
export default async function StudioSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return renderStudio('submission', undefined, id);
}
