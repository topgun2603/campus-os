import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Submissions', robots: { index: false, follow: false } };

/** Handed-in work to review (S4-PUB-16). */
export default function StudioSubmissionsPage() {
  return renderStudio('submissions');
}
