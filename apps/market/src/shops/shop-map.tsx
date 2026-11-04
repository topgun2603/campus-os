'use client';

/**
 * The shops on a real map: Leaflet on OpenStreetMap, with no key and no vendor
 * contract. A pin for each shop, one for the buyer, and a popup that goes to
 * the shop. Leaflet touches the window, so it loads in the browser only; the
 * list beside the map is complete without it, which is also what a buyer sees
 * if the tiles cannot load.
 *
 * Popups are built from DOM nodes, never HTML strings, so a shop's name can
 * never become markup.
 */
import 'leaflet/dist/leaflet.css';
import type { Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { ShopCard } from '../market-api.ts';
import { formatKm, type BuyerLocation } from '../geo.ts';
import { SELLER_KIND } from '../labels.ts';
import { cn } from '../lib/cn.ts';

const pinHtml = (tone: string, text: string) =>
  `<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${tone};border:2px solid #fff;box-shadow:0 2px 6px rgb(0 0 0/.35)"><span style="transform:rotate(45deg);color:#fff;font:700 11px/1 system-ui">${text}</span></span>`;

const TONE: Record<ShopCard['kind'], [string, string]> = {
  xerox: ['#0F766E', 'X'],
  stationery: ['#2F4A7A', 'S'],
  uniforms: ['#6E3A52', 'U'],
  books: ['#2D6466', 'B'],
  sports: ['#4F6B3A', 'P'],
  maker: ['#111418', 'M'],
};

/** India, when the buyer has not said where they are. */
const INDIA: [number, number] = [21.5, 79];

export function ShopMap({ shops, location, className }: { shops: ShopCard[]; location: BuyerLocation | null; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let L: typeof import('leaflet');
      try {
        L = (await import('leaflet')).default;
      } catch {
        setFailed(true);
        return;
      }
      if (cancelled || !host.current || map.current) return;
      const m = L.map(host.current, { scrollWheelZoom: false, attributionControl: true }).setView(location ? [location.lat, location.lng] : INDIA, location ? 13 : 5);
      map.current = m;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);

      const points: [number, number][] = [];
      for (const s of shops) {
        const [tone, letter] = TONE[s.kind];
        const icon = L.divIcon({ html: pinHtml(tone, letter), className: '', iconSize: [30, 30], iconAnchor: [15, 34], popupAnchor: [0, -32] });
        const box = document.createElement('div');
        const link = document.createElement('a');
        link.href = `/sellers/${s.slug}`;
        link.textContent = s.name;
        link.style.cssText = 'font-weight:600;color:inherit;display:block';
        const sub = document.createElement('div');
        sub.textContent = [SELLER_KIND[s.kind].label, s.km !== null ? formatKm(s.km) : null].filter(Boolean).join(' · ');
        box.append(link, sub);
        L.marker([s.lat, s.lng], { icon, title: s.name, alt: s.name }).addTo(m).bindPopup(box);
        points.push([s.lat, s.lng]);
      }
      if (location) {
        const you = L.divIcon({ html: '<span style="display:block;width:18px;height:18px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 6px rgb(26 115 232/.22)"></span>', className: '', iconSize: [18, 18], iconAnchor: [9, 9] });
        L.marker([location.lat, location.lng], { icon: you, title: 'You are here', alt: 'You are here', zIndexOffset: 1000 }).addTo(m);
        // Frame the buyer and the closest shops, rather than every shop the filters let through.
        const closest = points.slice(0, 12);
        if (closest.length) m.fitBounds(L.latLngBounds([[location.lat, location.lng], ...closest]), { padding: [36, 36], maxZoom: 15 });
      } else if (points.length) {
        m.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 13 });
      }
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // The page reloads on any change of filter or location, so this draws once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) {
    return (
      <div role="status" className={cn('grid place-items-center rounded-2xl border bg-muted p-6 text-center text-[14px] text-muted-foreground', className)}>
        The map could not load. Every shop is in the list, with its distance and directions.
      </div>
    );
  }
  return <div ref={host} role="region" aria-label="Map of shops" className={cn('isolate overflow-hidden rounded-2xl border bg-mat', className)} />;
}
