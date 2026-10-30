import type { Metadata } from 'next';
import { renderStudio } from '../../../../render';

export const metadata: Metadata = { title: 'Write a lesson', robots: { index: false, follow: false } };

/** Writing one text lesson of a course (S4-PUB-14). */
export default async function StudioWritePage({ params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return renderStudio('write', id, lessonId);
}
