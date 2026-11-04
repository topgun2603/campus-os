'use client';

import { useQuery } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import type { VendorShop } from '../vendor/model.ts';
import { getJson } from './data.ts';

/** On the dashboard: a seller with no place cannot be found or collected from. */
export function ShopNudge() {
  const q = useQuery({ queryKey: ['shop'], queryFn: () => getJson<VendorShop>('/api/vendor/shop'), retry: false });
  if (!q.data || q.data.lat !== null) return null;
  return (
    <a href="/shop" data-part="shop-nudge" className="mb-5 flex items-center gap-3 rounded-card border border-primary/30 bg-accent p-4 hover:border-primary">
      <span className="grid size-10 flex-none place-items-center rounded-[12px] bg-primary text-primary-foreground">
        <Store className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">Put your shop on the map</span>
        <span className="block text-[13.5px] text-muted-foreground">Buyers near you cannot find you or collect from you until you do.</span>
      </span>
    </a>
  );
}
