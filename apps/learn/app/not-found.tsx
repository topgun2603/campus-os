import type { Metadata } from 'next';
import { PageWrap, StateView } from '../src/ui/parts';
import { requestStrings } from './strings';

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default async function NotFound() {
  const { t } = await requestStrings();
  return (
    <PageWrap>
      <StateView kind="notFound" t={t} action={{ href: '/search', label: t.browse }} />
    </PageWrap>
  );
}
