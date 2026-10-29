import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Reviews', robots: { index: false, follow: false } };

/** What learners say about the creator's courses, and the creator's replies (S4-PUB-20). */
export default function StudioReviewsPage() {
  return renderStudio('reviews');
}
