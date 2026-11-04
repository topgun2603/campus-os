'use client';

/**
 * Where the buyer is: the pill in the header, and the sheet it opens. Three
 * ways to answer: the browser's own location, a PIN or a locality typed in, or
 * one of the big cities. Whatever they pick goes to this site's /api/location
 * and the page reloads with every distance worked out on the server.
 *
 * The browser only asks when the buyer taps the button, never on page load, so
 * nobody is met with a permission prompt before they know why.
 */
import { ChevronDown, Crosshair, MapPin, Search, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BuyerLocation } from '../geo.ts';
import { POPULAR_PLACES, placeLabel } from '../places.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Sheet } from '../ui/sheet.tsx';

interface LocationApi {
  location: BuyerLocation | null;
  choose: () => void;
}

const Ctx = createContext<LocationApi | null>(null);

export function useLocation(): LocationApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useLocation outside LocationProvider');
  return c;
}

const GEO_ERROR: Record<number, string> = {
  1: 'Location is blocked for this site. Allow it from the lock icon in your address bar, or type your PIN code below.',
  2: 'Your device could not find where you are. Type your PIN code below instead.',
  3: 'Finding your location took too long. Try again, or type your PIN code below.',
};

async function send(body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch('/api/location', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as { error?: string };
    return r.ok ? { ok: true } : { ok: false, error: data.error ?? 'server' };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

const SEND_ERROR: Record<string, string> = {
  offline: 'You are offline. Check your connection and try again.',
  'outside-india': 'Your location looks to be outside India, where our shops are. Type an Indian PIN code below.',
  'unknown-place': 'We do not know that place yet. Try a nearby locality or PIN code.',
};

interface Suggestion {
  label: string;
  pin: string;
  state: string;
}

function Picker() {
  const { location } = useLocation();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const words = q.trim();
    if (words.length < 2) {
      setItems([]);
      setSearched(false);
      return;
    }
    const stop = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/places?q=${encodeURIComponent(words)}`, { signal: stop.signal });
        const data = (await r.json()) as { items: Suggestion[] };
        setItems(data.items);
        setSearched(true);
      } catch {
        /* a dropped keystroke's request: the next one answers */
      }
    }, 160);
    return () => {
      stop.abort();
      clearTimeout(t);
    };
  }, [q]);

  const apply = async (key: string, body: unknown) => {
    setBusy(key);
    setError(null);
    const r = await send(body);
    if (r.ok) {
      window.location.reload();
      return;
    }
    setBusy(null);
    setError(SEND_ERROR[r.error ?? ''] ?? 'That did not work. Try again in a moment.');
  };

  const useDevice = () => {
    setError(null);
    if (!('geolocation' in navigator)) {
      setError('This browser cannot share a location. Type your PIN code below.');
      return;
    }
    setBusy('gps');
    navigator.geolocation.getCurrentPosition(
      (p) => void apply('gps', { lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => {
        setBusy(null);
        setError(GEO_ERROR[e.code] ?? GEO_ERROR[2]!);
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 300_000 },
    );
  };

  return (
    <div className="space-y-5">
      <Button size="lg" className="w-full" onClick={useDevice} disabled={busy !== null}>
        {busy === 'gps' ? <Spinner className="size-5" /> : <Crosshair aria-hidden="true" />}
        {busy === 'gps' ? 'Finding you…' : 'Use my current location'}
      </Button>
      {error ? (
        <p role="alert" className="rounded-xl bg-highlight px-3.5 py-2.5 text-[13.5px] leading-snug text-highlight-foreground">
          {error}
        </p>
      ) : null}
      <div>
        <label htmlFor="place" className="mb-1.5 block text-[13px] font-semibold">
          Or type your PIN code or area
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            id="place"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="560066, or Whitefield"
            autoComplete="postal-code"
            maxLength={60}
            className="h-12 w-full rounded-xl border border-input bg-card pl-11 pr-4 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15"
          />
        </div>
        {items.length ? (
          <ul className="mt-2 divide-y overflow-hidden rounded-xl border bg-card">
            {items.map((p) => (
              <li key={p.pin + p.label}>
                <button type="button" onClick={() => void apply(p.pin, { pin: p.pin })} disabled={busy !== null} className="flex w-full items-center gap-3 px-3.5 py-3 text-left text-[14px] hover:bg-muted">
                  <MapPin className="size-4 flex-none text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-medium">{p.label}</span>
                  <span className="text-[12.5px] tabular-nums text-muted-foreground">{busy === p.pin ? 'Setting…' : p.pin}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : searched ? (
          <p role="status" className="mt-2 text-[13px] text-muted-foreground">
            We do not know that place yet. Try a nearby area, or one of the cities below.
          </p>
        ) : null}
      </div>
      <div>
        <p className="mb-2 text-[13px] font-semibold">Popular</p>
        <ul className="flex flex-wrap gap-2">
          {POPULAR_PLACES.map((p) => (
            <li key={p.pin}>
              <button type="button" onClick={() => void apply(p.pin, { pin: p.pin })} disabled={busy !== null} className="rounded-full border bg-card px-3 py-1.5 text-[13px] hover:border-foreground/40">
                {placeLabel(p)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {location ? (
        <button type="button" onClick={() => void apply('clear', { clear: true })} disabled={busy !== null} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground">
          <X className="size-3.5" aria-hidden="true" /> Forget my location
        </button>
      ) : null}
      <p className="text-[12px] leading-relaxed text-muted-foreground">Used only to show how far shops are and when things can reach you. Kept in this browser, rounded to about 100 metres, and never on your profile.</p>
    </div>
  );
}

export function LocationProvider({ location, children }: { location: BuyerLocation | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const choose = useCallback(() => setOpen(true), []);
  const api = useMemo(() => ({ location, choose }), [location, choose]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <Sheet open={open} onOpenChange={setOpen} side="right" closeLabel="Close" title="Where are you shopping from?" description="See shops near you, how far they are, and what can reach you today.">
        {open ? <Picker /> : null}
      </Sheet>
    </Ctx.Provider>
  );
}

/** The header's answer to "where am I shopping from?". */
export function LocationPill({ className, wide = false }: { className?: string; wide?: boolean }) {
  const { location, choose } = useLocation();
  return (
    <button
      type="button"
      onClick={choose}
      className={cn('flex min-w-0 items-center gap-2 rounded-xl text-left hover:bg-muted', wide ? 'w-full bg-muted/70 px-3 py-2' : 'px-2 py-1.5', className)}
      aria-label={location ? `Shopping near ${location.label}. Change location` : 'Set your location'}
    >
      <MapPin className={cn('size-[18px] flex-none', location ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
      <span className="min-w-0 flex-1 leading-tight">
        {wide ? null : <span className="block text-[11px] font-medium text-muted-foreground">{location ? 'Shopping near' : 'Hello'}</span>}
        <span className="flex items-center gap-1 text-[13px] font-semibold">
          <span className={cn('truncate', !wide && 'max-w-[11rem]')}>
            {location ? (wide ? `Near ${location.label}${location.pin ? ` ${location.pin}` : ''}` : location.label) : 'Set your location'}
          </span>
          <ChevronDown className="size-3.5 flex-none text-muted-foreground" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
