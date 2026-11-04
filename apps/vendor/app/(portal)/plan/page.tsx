import type { Metadata } from 'next';
import { PlanApp } from '../../../src/portal/plan';

export const metadata: Metadata = { title: 'Plan and charges', robots: { index: false, follow: false } };

/** What the seller pays, where the month stands, and each month's charge (S4-MKT-09). */
export default function PlanPage() {
  return <PlanApp />;
}
