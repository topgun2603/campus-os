import 'leaflet/dist/leaflet.css';
import type { Metadata } from 'next';
import { ShopApp } from '../../../src/portal/shop';

export const metadata: Metadata = { title: 'Your shop', robots: { index: false, follow: false } };

/** What kind of shop, where, when it is open and what it offers (S4-PUB-33). */
export default function ShopPage() {
  return <ShopApp />;
}
