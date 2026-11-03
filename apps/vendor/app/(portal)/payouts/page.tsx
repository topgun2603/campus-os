import type { Metadata } from 'next';
import { PayoutsApp } from '../../../src/portal/payouts';

export const metadata: Metadata = { title: 'Payouts', robots: { index: false, follow: false } };

/** What the seller is owed and paid, by escrow state, and the two-person bank change (S4-PUB-28). */
export default function PayoutsPage() {
  return <PayoutsApp />;
}
