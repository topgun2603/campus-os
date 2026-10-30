import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Shorts', robots: { index: false, follow: false } };

/** The creator's shorts, and the way to a new one (S4-PUB-10). */
export default function StudioShortsPage() {
  return renderStudio('shorts');
}
