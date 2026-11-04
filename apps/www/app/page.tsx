import type { Metadata } from 'next';
import { HomeWorld } from '../src/worlds/home/page';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Page() {
  return <HomeWorld />;
}
