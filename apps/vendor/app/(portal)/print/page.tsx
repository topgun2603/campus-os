import type { Metadata } from 'next';
import { PrintJobsApp } from '../../../src/portal/print-jobs';

export const metadata: Metadata = { title: 'Print jobs', robots: { index: false, follow: false } };

/** The files buyers have paid to print (S4-PUB-36). */
export default function PrintJobsPage() {
  return <PrintJobsApp />;
}
