import type { Metadata } from 'next';
import { renderStudio } from '../../../../render';

export const metadata: Metadata = { title: 'Build a quiz', robots: { index: false, follow: false } };

/** Building one quiz of a course (S4-PUB-15). */
export default async function StudioQuizPage({ params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return renderStudio('quiz', id, lessonId);
}
