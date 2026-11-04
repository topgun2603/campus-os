import type { Metadata } from 'next';
import { CounterApp } from '../../../src/portal/counter';

export const metadata: Metadata = { title: 'Counter', robots: { index: false, follow: false } };

/** Buyers collecting from the shop: the code, the cash and the hand-over (S4-PUB-33). */
export default function CounterPage() {
  return <CounterApp />;
}
