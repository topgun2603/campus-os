import type { Metadata } from 'next';
import { isDemo, listPrintShops } from '../../src/market-api';
import { PrintStudio } from '../../src/views/print';
import { PageWrap, StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = {
  title: 'Xerox and print near you',
  description: 'Send PDFs and photos to a xerox shop near you. Choose the pages, black and white or colour, one side or both, and the size of a photo. Pay online and collect from the shop.',
  alternates: { canonical: '/print' },
};
export const dynamic = 'force-dynamic';

export default async function PrintPage() {
  const { near, who } = await currentVisitor();
  const r = await listPrintShops({ near, demo: isDemo() });
  if (r.kind !== 'ok') {
    return (
      <PageWrap>
        <StateView kind={r.kind === 'error' ? stateForReason(r.reason) : 'empty'} action={{ href: '/print', label: 'Try again' }} />
      </PageWrap>
    );
  }
  return <PrintStudio shops={r.data} location={near} now={Date.now()} live={!isDemo()} signedIn={who !== null} />;
}
