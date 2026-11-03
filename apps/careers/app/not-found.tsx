import type { Metadata } from 'next';
import { Band, PageWrap, StateView } from '../src/ui/parts';

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <>
      <Band className="-mt-16 h-40 pt-16" />
      <PageWrap>
        <StateView kind="notFound" action={{ href: '/jobs', label: 'Browse open jobs' }} />
      </PageWrap>
    </>
  );
}
