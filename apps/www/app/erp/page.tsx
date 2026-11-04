import type { Metadata } from 'next';
import { ErpWorld } from '../../src/worlds/erp/page';

export const metadata: Metadata = { title: 'School ERP', alternates: { canonical: '/erp' } };

export default function Page() {
  return <ErpWorld />;
}
