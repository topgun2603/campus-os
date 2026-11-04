'use client';

/**
 * Where the shop is, on a real map: tap the map or drag the pin. Leaflet on
 * OpenStreetMap, as the storefront's map (ADR-0031), and loaded in the browser
 * only. If the tiles or the library cannot load, the owner can still type the
 * numbers, so a bad connection never stops a shop being set up.
 */
import type { Map as LeafletMap, Marker } from 'leaflet';
import { LocateFixed, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';

/** India, until the shop has a place. */
const INDIA: [number, number] = [21.5, 79];

const PIN_HTML = '<span style="display:grid;place-items:center;width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--primary);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)"></span>';

/** Six decimals is about ten centimetres: more than a shop needs, and what the database keeps. */
const fine = (n: number): number => Math.round(n * 1e6) / 1e6;

export function ShopPin({ lat, lng, onChange, error }: { lat: number | null; lng: number | null; onChange: (lat: number, lng: number) => void; error?: string | undefined }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const place = useRef<((lat: number, lng: number, zoom?: boolean) => void) | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateProblem, setLocateProblem] = useState<string | null>(null);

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
      if (cancelled || !host.current) return;
      const start: [number, number] = lat !== null && lng !== null ? [lat, lng] : INDIA;
      const m = L.map(host.current, { scrollWheelZoom: false }).setView(start, lat !== null ? 16 : 5);
      map.current = m;
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
      let errors = 0;
      tiles.on('tileerror', () => {
        errors += 1;
        if (errors >= 4) setFailed(true);
      });
      const icon = L.divIcon({ html: PIN_HTML, className: '', iconSize: [34, 34], iconAnchor: [17, 34] });
      const put = (a: number, b: number, zoom = false) => {
        if (marker.current) marker.current.setLatLng([a, b]);
        else {
          marker.current = L.marker([a, b], { icon, draggable: true, autoPan: true, title: 'Your shop', alt: 'Your shop' }).addTo(m);
          marker.current.on('dragend', () => {
            const at = marker.current?.getLatLng();
            if (at) change.current(fine(at.lat), fine(at.lng));
          });
        }
        if (zoom) m.setView([a, b], 17);
      };
      place.current = put;
      if (lat !== null && lng !== null) put(lat, lng);
      m.on('click', (e: { latlng: { lat: number; lng: number } }) => {
        put(e.latlng.lat, e.latlng.lng);
        change.current(fine(e.latlng.lat), fine(e.latlng.lng));
      });
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
      place.current = null;
    };
    // The map is made once; the pin moves through `place`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const useMyLocation = () => {
    setLocateProblem(null);
    if (!('geolocation' in navigator)) {
      setLocateProblem('This browser cannot find your location. Tap your shop on the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        const a = fine(p.coords.latitude);
        const b = fine(p.coords.longitude);
        place.current?.(a, b, true);
        change.current(a, b);
      },
      (e) => {
        setLocating(false);
        setLocateProblem(e.code === e.PERMISSION_DENIED ? 'Location is blocked for this site. Tap your shop on the map instead.' : 'We could not find your location. Tap your shop on the map instead.');
      },
      { enableHighAccuracy: true, timeout: 12_000 },
    );
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
          <MapPin className="size-4 text-primary" aria-hidden="true" /> Pin on the map
        </p>
        <Button type="button" variant="outline" size="sm" onClick={useMyLocation} disabled={locating}>
          {locating ? <Spinner /> : <LocateFixed aria-hidden="true" />}
          I am at my shop now
        </Button>
      </div>
      {/*
        isolate: Leaflet's panes carry high z-indexes, which must not sit over the portal's menus.
        What changes goes on the wrapper. Leaflet adds its own classes to the host, and React
        rewriting the host's className would take them off and blank the map.
      */}
      <div className={cn('isolate overflow-hidden rounded-[16px] border', error ? 'border-destructive' : '', failed ? 'hidden' : '')}>
        <div ref={host} data-part="shop-map" aria-label="Map. Tap your shop to put the pin on it." className="h-72 w-full bg-muted sm:h-96" />
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">{lat !== null && lng !== null ? 'Drag the pin if it is not exactly on your shop.' : 'Zoom in and tap your shop. Buyers see their distance in km from this pin.'}</p>
      {locateProblem ? (
        <p role="status" className="mt-1 text-[13px] text-destructive">
          {locateProblem}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {failed ? (
        <div role="status" className="mt-2 grid gap-3 rounded-[14px] border bg-muted/40 p-4 sm:grid-cols-2">
          <p className="text-[13px] text-muted-foreground sm:col-span-2">The map did not load. Enter your shop’s location from Google Maps or your phone instead, or try again later.</p>
          <Field id="shop-lat" label="Latitude">
            <Input id="shop-lat" inputMode="decimal" value={lat ?? ''} onChange={(e) => { const n = Number.parseFloat(e.target.value); if (Number.isFinite(n)) onChange(n, lng ?? 0); }} />
          </Field>
          <Field id="shop-lng" label="Longitude">
            <Input id="shop-lng" inputMode="decimal" value={lng ?? ''} onChange={(e) => { const n = Number.parseFloat(e.target.value); if (Number.isFinite(n)) onChange(lat ?? 0, n); }} />
          </Field>
        </div>
      ) : null}
    </div>
  );
}
