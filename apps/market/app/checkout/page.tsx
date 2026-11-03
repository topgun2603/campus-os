import type { Metadata } from 'next';
import { loadBuyer } from '../../src/load';
import { Checkout } from '../../src/checkout/checkout';
import { PageWrap, StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  const { session } = await currentVisitor();
  const buyer = await loadBuyer(session);
  if (buyer.kind === 'noPermission') {
    return <StateView kind="noPermission" title="Sign in to check out" body="Schools check out with their console account, parents with their phone. Your basket stays as it is." action={{ href: '/sign-in?next=/checkout', label: 'Sign in' }} />;
  }
  if (buyer.kind !== 'ok') return <StateView kind={buyer.kind === 'error' ? stateForReason(buyer.reason) : 'error'} action={{ href: '/checkout', label: 'Try again' }} />;
  if (buyer.data.kind === 'school' && !buyer.data.canPurchase) {
    return <StateView kind="noPermission" title="Your role can browse, not buy" body="Placing orders for the school is a permission your admin grants. Ask them to add purchasing to your role, or send your basket to the purchase officer." action={{ href: '/', label: 'Back to the market' }} />;
  }
  return (
    <PageWrap className="py-10 sm:py-14">
      <Checkout buyer={buyer.data} />
    </PageWrap>
  );
}
