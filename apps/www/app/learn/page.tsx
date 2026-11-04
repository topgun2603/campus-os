import type { Metadata } from 'next';
import { LearnWorld } from '../../src/worlds/learn/page';

export const metadata: Metadata = { title: 'Learn', alternates: { canonical: '/learn' } };

export default function Page() {
  return <LearnWorld />;
}
