import type { Metadata } from 'next';
import { CareersWorld } from '../../src/worlds/careers/page';

export const metadata: Metadata = { title: 'Careers', alternates: { canonical: '/careers' } };

export default function Page() {
  return <CareersWorld />;
}
