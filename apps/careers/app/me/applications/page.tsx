import type { Metadata } from 'next';
import { ApplicationsScreen } from '../../../src/candidate/applications';

export const metadata: Metadata = { title: 'Your applications', robots: { index: false, follow: false } };

export default function ApplicationsPage() {
  return <ApplicationsScreen />;
}
