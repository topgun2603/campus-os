import type { Metadata } from 'next';
import { TransportWorld } from '../../src/worlds/transport/page';

export const metadata: Metadata = { title: 'Transport', alternates: { canonical: '/transport' } };

export default function Page() {
  return <TransportWorld />;
}
