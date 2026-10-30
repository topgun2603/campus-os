import { CheckoutSkeleton } from '../../../../src/checkout/app';
import { PageWrap } from '../../../../src/ui/parts';

export default function Loading() {
  return (
    <PageWrap className="pt-6 sm:pt-10">
      <div className="h-5 w-32" />
      <div className="mb-6 mt-3 h-11 w-48 sm:mb-8" />
      <CheckoutSkeleton />
    </PageWrap>
  );
}
