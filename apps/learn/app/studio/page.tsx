import type { Metadata } from 'next';
import { renderStudio } from './render';

export const metadata: Metadata = { title: 'Studio', robots: { index: false, follow: false } };

/** The creator's dashboard: what they can do now, and what is left to set up (S4-PUB-05). */
export default function StudioPage() {
  return renderStudio('dashboard');
}
