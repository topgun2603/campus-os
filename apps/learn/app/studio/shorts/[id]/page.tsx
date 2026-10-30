import type { Metadata } from 'next';
import { renderStudio } from '../../render';

export const metadata: Metadata = { title: 'Short', robots: { index: false, follow: false } };

/** One short: its status, thumbnail and details (S4-PUB-10). */
export default async function StudioShortPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return renderStudio('short', undefined, id);
}
