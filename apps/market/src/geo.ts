/**
 * Where the buyer is, and how far a shop is from them (S4-PUB-32, ADR-0031).
 *
 * Distance is the great-circle distance by the same haversine ADR-0019 chose
 * for transport: no PostGIS, no routing vendor. It is a straight line, so a
 * page says "km away", not "km by road".
 *
 * The location lives in one cookie on this site, rounded to about 100 metres.
 * It is the buyer's to change or clear at any time, and nothing here stores it
 * anywhere else.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface BuyerLocation extends GeoPoint {
  /** "Whitefield, Bengaluru", or "Your location" for a GPS fix with no known place near it. */
  label: string;
  pin: string | null;
  source: 'gps' | 'search';
}

export const LOCATION_COOKIE = 'market_loc';
export const LOCATION_MAX_AGE = 30 * 24 * 60 * 60;

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "450 m", "2.4 km", "38 km", "1,840 km". */
export function formatKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-IN')} km`;
}

/** India's bounding box. A point outside it is a mistake or a forgery, not a buyer. */
export const inIndia = (p: GeoPoint): boolean => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat >= 6 && p.lat <= 38 && p.lng >= 68 && p.lng <= 98;

/** About 110 metres: enough to order shops by distance, too coarse to name a house. */
const coarse = (n: number): number => Math.round(n * 1000) / 1000;

export function encodeLocation(loc: BuyerLocation): string {
  return Buffer.from(JSON.stringify({ a: coarse(loc.lat), o: coarse(loc.lng), l: loc.label.slice(0, 80), p: loc.pin, s: loc.source }), 'utf8').toString('base64url');
}

export function decodeLocation(value: string | undefined): BuyerLocation | null {
  if (!value || value.length > 400) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { a?: unknown; o?: unknown; l?: unknown; p?: unknown; s?: unknown };
    if (typeof raw.a !== 'number' || typeof raw.o !== 'number' || typeof raw.l !== 'string') return null;
    if (!inIndia({ lat: raw.a, lng: raw.o })) return null;
    const pin = typeof raw.p === 'string' && /^[1-9][0-9]{5}$/.test(raw.p) ? raw.p : null;
    return { lat: raw.a, lng: raw.o, label: raw.l.slice(0, 80), pin, source: raw.s === 'gps' ? 'gps' : 'search' };
  } catch {
    return null;
  }
}

/** Opens the buyer's own maps app with the shop as the destination. */
export const directionsUrl = (p: GeoPoint): string => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

// ---------------------------------------------------------------- open hours

export interface ShopHours {
  /** Minutes after midnight, IST. */
  opens: number;
  closes: number;
  /** A day of the week, Sunday 0, or null when open every day. */
  closedOn: number | null;
}

/** Shop hours are Indian wall-clock time, whichever timezone the server runs in. */
function istNow(now: number): { day: number; minutes: number } {
  const ist = new Date(now + 5.5 * 3_600_000);
  return { day: ist.getUTCDay(), minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

export function isOpen(hours: ShopHours, now: number): boolean {
  const { day, minutes } = istNow(now);
  return day !== hours.closedOn && minutes >= hours.opens && minutes < hours.closes;
}

const clock = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const suffix = h >= 12 ? 'pm' : 'am';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${suffix}`;
};

/** "Open till 8:30pm", "Opens at 9am", "Opens Monday at 9am". */
export function hoursText(hours: ShopHours, now: number): string {
  const { day, minutes } = istNow(now);
  if (isOpen(hours, now)) return `Open till ${clock(hours.closes)}`;
  const opensLaterToday = day !== hours.closedOn && minutes < hours.opens;
  if (opensLaterToday) return `Opens at ${clock(hours.opens)}`;
  const tomorrow = (day + 1) % 7;
  if (tomorrow !== hours.closedOn) return `Opens tomorrow at ${clock(hours.opens)}`;
  const after = new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + ((tomorrow + 1) % 7))));
  return `Opens ${after} at ${clock(hours.opens)}`;
}

export const hoursRange = (hours: ShopHours): string => `${clock(hours.opens)} – ${clock(hours.closes)}`;
