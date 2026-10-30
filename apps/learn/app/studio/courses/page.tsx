import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Courses', robots: { index: false, follow: false } };

/** The creator's courses, and the way to a new one (S4-PUB-06). */
export default function StudioCoursesPage() {
  return renderStudio('courses');
}
