import type { Metadata } from 'next';
import { KycApp } from '../../../src/portal/kyc';

export const metadata: Metadata = { title: 'KYC and business', robots: { index: false, follow: false } };

/** The guided KYC: business, GSTIN and PAN, payout bank, review - beside the status timeline (S4-PUB-27). */
export default function KycPage() {
  return <KycApp />;
}
