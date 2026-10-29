import type { Metadata } from 'next';
import { renderStudio } from '../../../../render';

export const metadata: Metadata = { title: 'Set an assignment', robots: { index: false, follow: false } };

/** Writing one assignment's brief (S4-PUB-16). */
export default async function StudioAssignmentPage({ params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return renderStudio('assignment', id, lessonId);
}
