import type { Metadata } from 'next';
import { DashboardApp } from '../../../src/portal/dashboard';
import { currentWho } from '../../session';

export const metadata: Metadata = { title: 'Dashboard', robots: { index: false, follow: false } };

/** What waits on the seller, what they sold, and where the money is (S4-PUB-27). */
export default async function DashboardPage() {
  const who = await currentWho();
  return <DashboardApp name={who?.name ?? ''} />;
}
