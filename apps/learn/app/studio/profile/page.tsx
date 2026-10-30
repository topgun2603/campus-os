import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Profile', robots: { index: false, follow: false } };

/** How learners see the creator (S4-PUB-05). */
export default function StudioProfilePage() {
  return renderStudio('profile');
}
