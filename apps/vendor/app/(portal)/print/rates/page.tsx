import type { Metadata } from 'next';
import { PrintRatesApp } from '../../../../src/portal/print-rates';

export const metadata: Metadata = { title: 'Your print rates', robots: { index: false, follow: false } };

/** What this shop charges to print (S4-PUB-36). */
export default function PrintRatesPage() {
  return <PrintRatesApp />;
}
