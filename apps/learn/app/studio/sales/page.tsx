import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Sales and payouts', robots: { index: false, follow: false } };

/** What the creator sold, what the platform kept, and what reached their bank (S4-PUB-07). */
export default function StudioSalesPage() {
  return renderStudio('sales');
}
