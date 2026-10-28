import type { Metadata } from 'next';
import { renderStudio } from '../../render';

export const metadata: Metadata = { title: 'Edit course', robots: { index: false, follow: false } };

/** One course's builder: details, curriculum, pricing, review and submit (S4-PUB-06). */
export default async function StudioCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return renderStudio('course', id);
}
