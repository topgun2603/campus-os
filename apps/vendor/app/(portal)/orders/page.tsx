import type { Metadata } from 'next';
import { OrdersApp } from '../../../src/portal/orders';

export const metadata: Metadata = { title: 'Orders', robots: { index: false, follow: false } };

/** Every paid order at every school: accept, dispatch, deliver (S4-PUB-28). */
export default function OrdersPage() {
  return <OrdersApp />;
}
