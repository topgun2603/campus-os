import type { Metadata } from 'next';
import { renderStudio } from '../render';

export const metadata: Metadata = { title: 'Payouts & KYC', robots: { index: false, follow: false } };

/** PAN and bank verification, and where it stands (S4-PUB-05 on S4-PAY-01). */
export default function StudioKycPage() {
  return renderStudio('kyc');
}
