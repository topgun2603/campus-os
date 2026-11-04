import type { Metadata } from 'next';
import { VendorWorld } from '../../src/worlds/vendor/page';

export const metadata: Metadata = { title: 'Sell to schools', alternates: { canonical: '/vendor' } };

export default function Page() {
  return <VendorWorld />;
}
