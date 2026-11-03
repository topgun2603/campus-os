import type { Metadata } from 'next';
import { loadOrder } from '../../../src/load';
import { OrderView } from '../../../src/views/orders';
import { StateView, stateForReason } from '../../../src/ui/parts';
import { currentVisitor } from '../../session';

export const metadata: Metadata = { title: 'Order', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function OrderPage({ params, searchParams }: Props) {
  const [{ id }, sp, { session }] = await Promise.all([params, searchParams, currentVisitor()]);
  const order = await loadOrder(id, session);
  if (order.kind === 'noPermission') return <StateView kind="noPermission" action={{ href: `/sign-in?next=/orders/${encodeURIComponent(id)}`, label: 'Sign in' }} />;
  if (order.kind === 'notFound') return <StateView kind="notFound" title="We can’t find that order" body="It may belong to another account. Your own orders are all on your orders page." action={{ href: '/orders', label: 'Your orders' }} />;
  if (order.kind !== 'ok') return <StateView kind={stateForReason(order.reason)} action={{ href: `/orders/${encodeURIComponent(id)}`, label: 'Try again' }} />;
  return <OrderView order={order.data} placed={sp['placed'] === '1'} />;
}
