/**
 * Where a seller is, and how far from a buyer (S4-MKT-07, ADR-0031 rule 7).
 * Pure, so the catalogue and the checkout agree, and the tests can prove them.
 */
export interface ShopHours {
  opens: number;
  closes: number;
  closedOn: number | null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** Cash waits on the CA's answer on TCS and TDS (ADR-0031): off until a deployment says otherwise. */
export const cashOpen = (): boolean => process.env['MARKET_CASH_ENABLED'] === '1';

/** Cash stops here per seller, with the fee a shop collects on it (ADR-0031, ADR-0032). */
export const COD_LIMIT_PAISE = 50_000_00;

const EARTH_KM = 6371;
const radians = (d: number): number => (d * Math.PI) / 180;

/** Straight-line kilometres, as ADR-0019 chose. Shown as "km away", never as a road distance. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A buyer's place from the x-buyer-near header. A header rather than a query
 * string, because a query string is written down by every proxy it passes.
 * Rounded to about 100 metres. Anything not in India's box is no place at all.
 */
export function parseNear(raw: string | undefined): LatLng | null {
  const m = /^(-?\d{1,2}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?)$/.exec((raw ?? '').trim());
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (lat < 6 || lat > 38 || lng < 68 || lng > 98) return null;
  return { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
}

const IST_OFFSET_MINUTES = 330;

/** Whether a shop is open at this moment, by the clock in India. */
export function isOpenNow(hours: ShopHours, now: number = Date.now()): boolean {
  const ist = new Date(now + IST_OFFSET_MINUTES * 60_000);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return ist.getUTCDay() !== hours.closedOn && minutes >= hours.opens && minutes < hours.closes;
}
