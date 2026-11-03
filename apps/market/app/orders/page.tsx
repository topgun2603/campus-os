import type { Metadata } from 'next';
import { loadOrders } from '../../src/load';
import { OrdersList } from '../../src/views/orders';
import { StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = { title: 'Your orders', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function OrdersPage() {
  const { session } = await currentVisitor();
  const { buyer, orders } = await loadOrders(session);
  if (buyer.kind === 'noPermission' || orders.kind === 'noPermission') return <StateView kind="noPermission" action={{ href: '/sign-in?next=/orders', label: 'Sign in' }} />;
  if (buyer.kind !== 'ok') return <StateView kind={buyer.kind === 'error' ? stateForReason(buyer.reason) : 'error'} action={{ href: '/orders', label: 'Try again' }} />;
  if (orders.kind !== 'ok') return <StateView kind={orders.kind === 'error' ? stateForReason(orders.reason) : 'error'} action={{ href: '/orders', label: 'Try again' }} />;
  return <OrdersList orders={orders.data.items} buyer={buyer.data} />;
}
