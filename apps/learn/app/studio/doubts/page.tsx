import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Doubts', robots: { index: false, follow: false } };

/** Questions learners asked on the creator's courses, and the answers (S4-PUB-21). */
export default function StudioDoubtsPage() {
  return renderStudio('doubts');
}
